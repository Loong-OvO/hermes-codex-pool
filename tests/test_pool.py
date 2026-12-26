"""Run in a fresh process: python -B tests/test_pool.py (using Hermes' Python)."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

if __name__ != '__main__':
    raise unittest.SkipTest('Run this file directly: it owns the process HOME')

sandbox = tempfile.TemporaryDirectory(prefix='pool-test-')
home = Path(sandbox.name) / '.hermes'
home.mkdir(mode=0o700)
os.environ.update(HOME=sandbox.name, HERMES_HOME=str(home))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import FastAPI
from fastapi.testclient import TestClient
from dashboard import plugin_api as api

if not (api.get_hermes_home() == api.get_default_hermes_root() == home == api.auth._auth_file_path().parent):
    raise RuntimeError('Test isolation failed')

app = FastAPI()
app.include_router(api.router)
client = TestClient(app)


def seed():
    records = [dict(id=i, priority=n, label='not-for-display', auth_type='oauth',
                    source=api.SOURCE_MANUAL_DEVICE_CODE, access_token='fixture-' + i,
                    refresh_token='test-refresh-' + i, last_status='ok', base_url=api.BASE)
               for n, i in enumerate(('alice', 'bob', 'carrie'))]
    records[1].update(last_status='exhausted', last_error_code=429,
                      last_error_reset_at=time.time() + 3600, last_status_at=time.time())
    (home / 'auth.json').write_text(json.dumps({'version': 1, 'providers': {},
                                   'credential_pool': {api.PROVIDER: records}}))


def state():
    response = client.get('/accounts')
    assert response.status_code == 200
    return response.json()


class PoolTest(unittest.TestCase):
    def setUp(self):
        seed()
        api._login = None
        api._cache.clear()
        self.view = state()['view']
        self.event = self.enterContext(patch.object(api, 'broadcast_plugin_event'))

    def submit(self, path, **items):
        return client.post('/' + path, json={'view':self.view, **items})

    def test_read_only_redaction(self):
        before = (home / 'auth.json').read_bytes()
        response = client.get('/accounts')
        self.assertIn('no-store', response.headers['cache-control'])
        self.assertEqual(before, (home / 'auth.json').read_bytes())
        for secret in ('not-for-display', 'fixture-', 'test-refresh-', 'access_token', 'refresh_token'):
            self.assertNotIn(secret, response.text)
        self.assertEqual(state()['next'], 'alice')
        self.assertEqual(state()['accounts'][1]['state'], 'cooldown')

    def test_move_preserves_tokens_and_cooldown(self):
        self.assertEqual(self.submit('move', id='bob', position=0).status_code, 200)
        rows = api._entries()
        self.assertEqual([(r.id,r.priority) for r in rows], [('bob',0),('alice',1),('carrie',2)])
        self.assertTrue(all(r.refresh_token == 'test-refresh-' + r.id for r in rows))
        self.assertEqual(state()['next'], 'alice')
        self.event.assert_called_once_with(api.ID, 'pool.changed', {})

    def test_stale_second_client_cannot_remove(self):
        self.assertEqual(self.submit('move', id='carrie', position=0).status_code, 200)
        self.assertEqual(self.submit('remove', id='alice', confirm='remove').status_code, 409)
        self.assertEqual(len(api._entries()), 3)

    def test_remove_and_last_usable(self):
        self.assertEqual(self.submit('remove', id='alice').status_code, 422)
        self.assertEqual(self.submit('remove', id='alice', confirm='remove').status_code, 200)
        self.view = state()['view']
        self.assertEqual(self.submit('remove', id='carrie', confirm='remove').status_code, 409)
        self.assertEqual(self.submit('remove', id='bob', confirm='remove').status_code, 200)
        self.view = state()['view']
        self.assertEqual(self.submit('remove', id='carrie', confirm='remove').status_code, 409)

    def test_fail_closed(self):
        self.assertEqual(self.submit('move', id='bob', position=-1).status_code, 422)
        self.assertEqual(self.submit('move', id='unknown', position=1).status_code, 409)
        self.assertEqual(self.submit('move', id='bob', position=7).status_code, 409)
        self.assertEqual(self.submit('move', id='bob', position=1, provider='other').status_code, 422)
        self.assertEqual(client.get('/accounts', headers={'Sec-Fetch-Site':'cross-site'}).status_code, 403)
        with patch.object(api, 'get_default_hermes_root', return_value=home.parent):
            self.assertEqual(client.get('/accounts').status_code, 403)
        with patch.object(api, 'get_pool_strategy', return_value='random'):
            self.assertEqual(self.submit('move', id='bob', position=0).status_code, 409)
        self.event.assert_not_called()

    def test_usage_cache_and_projection(self):
        limit = SimpleNamespace(label='Weekly', used_percent=37.5, reset_at=None)
        with patch.object(api, '_fetch_codex_account_usage_read_only', return_value=SimpleNamespace(
                windows=[limit], raw='sensitive')) as fetch:
            result = self.submit('usage', id='bob')
            self.assertEqual(result.json()['windows'], [{'kind':'weekly', 'reset':None, 'left':62.5}])
            self.assertNotIn('sensitive', result.text)
            self.submit('usage', id='bob')
            fetch.assert_called_once_with(base_url=api.BASE,api_key='fixture-bob')

    def test_usage_error_does_not_leak(self):
        with patch.object(api, '_fetch_codex_account_usage_read_only', side_effect=RuntimeError('private')):
            result = self.submit('usage', id='alice')
            self.assertEqual(result.json()['status'],'unavailable')
            self.assertNotIn('private', result.text)

    def test_add_only_appends_distinct_accounts(self):
        with patch.object(api, '_codex_principal_identity', side_effect=lambda k: ('org',k)):
            self.assertEqual(api._save_new({'access_token':'fixture-bob', 'refresh_token':'test'},self.view), 'duplicate')
            self.assertEqual(api._save_new({'access_token':'fixture-dan', 'refresh_token':'test'},self.view), 'added')
        rows = api._entries()
        self.assertEqual([e.id for e in rows[:3]], ['alice', 'bob', 'carrie'])
        self.assertEqual(rows[3].priority, 3)
        self.assertEqual(rows[3].source, api.SOURCE_MANUAL_DEVICE_CODE)
        self.assertNotIn('fixture-dan', str(state()))

    def test_device_flow_cancelled_before_exchange(self):
        data = dict(user_code='example', device_auth_id='private-id', interval=5)
        with patch.object(api.oauth, '_codex_request_user_code', return_value=data), \
                patch.object(api.threading.Thread,'start') as start:
            body = api.Start(view=self.view, confirm='add')
            reply = api.start(body)
            start.assert_called_once()
            self.assertNotIn('private-id', str(reply))
            with self.assertRaises(api.HTTPException):
                api.start(body)
        ticket = api.Ticket(ticket=reply['ticket'])
        with self.assertRaises(api.HTTPException):
            api.cancel(api.Ticket(ticket='x'*32))
        self.assertEqual(api.cancel(ticket)['state'], 'cancelled')
        with patch.object(api.oauth,'_codex_poll_authorization', return_value={}), \
                patch.object(api.oauth,'_codex_exchange_tokens') as exchange:
            api._worker(api._login, api._login['session'])
            exchange.assert_not_called()
        self.assertEqual(state()['view'],self.view)

    def test_device_flow_worker(self):
        job = dict(view=self.view,deadline=time.monotonic()+120,cancelled=False)
        with patch.object(api.oauth,'_codex_poll_authorization', return_value={'code':'test'}), \
                patch.object(api.oauth,'_codex_exchange_tokens',return_value={'access_token':'fixture-dan', 'refresh_token':'test'}), \
                patch.object(api,'_codex_principal_identity',side_effect=lambda k: ('org',k)):
            api._worker(job,{})
        self.assertEqual(job['state'],'added')
        self.assertEqual(len(state()['accounts']),4)


try:
    unittest.main(verbosity=2)
finally:
    sandbox.cleanup()
