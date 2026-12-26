"""Authenticated Hermes plugin API for the default home's Codex pool only."""

import contextvars
import math
import re
import secrets
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from agent.account_usage import _fetch_codex_account_usage_read_only
from agent.credential_pool import (
    AUTH_TYPE_OAUTH, SOURCE_MANUAL_DEVICE_CODE, PooledCredential,
    _codex_principal_identity, _exhausted_until, get_pool_strategy, load_pool,
)
from agent.credential_pool_selection import eligible_pool_entries
from hermes_cli import auth
from hermes_cli.auth_commands import release_removed_source
from hermes_cli.plugin_events import broadcast_plugin_event
from hermes_cli.web_routers import oauth
from hermes_constants import get_default_hermes_root, get_hermes_home

ID = 'hermes-codex-pool'
PROVIDER = 'openai-codex'
BASE = 'https://chatgpt.com/backend-api/codex'
# A view belongs to one API instance. A late click cannot target a new gateway.
_INSTANCE = secrets.token_urlsafe(18)


def _guard(request: Request, response: Response):
    # Mounted exclusively under Hermes' authenticated /api/plugins/<id>/ namespace.
    response.headers['Cache-Control'] = 'private, no-store'
    if get_hermes_home().resolve() != get_default_hermes_root().resolve():
        raise HTTPException(403, 'default_profile_only')
    if request.headers.get('sec-fetch-site') == 'cross-site':
        raise HTTPException(403, 'cross_site')
    if request.method != 'GET' and request.headers.get('content-type', '').split(';')[0].strip().lower() != 'application/json':
        raise HTTPException(415, 'json_required')


router = APIRouter(dependencies=[Depends(_guard)])


class Target(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    view: str = Field(min_length=12, max_length=8192)
    id: str = Field(min_length=1, max_length=80)


class Move(Target):
    position: int = Field(ge=0)


class Remove(Target):
    confirm: Literal['remove']


class Start(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    view: str = Field(min_length=12, max_length=8192)
    confirm: Literal['add']


class Ticket(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    ticket: str = Field(min_length=24, max_length=80)


def _entries():
    # Don't call load_pool/select on reads: seeding, refresh and cooldown changes are writes.
    rows = auth.read_credential_pool(PROVIDER)
    if not all(isinstance(r, dict) and re.fullmatch(r'[a-zA-Z0-9_-]{1,80}', str(r.get('id') or '')) for r in rows):
        raise HTTPException(409, 'unsupported_pool')
    entries = sorted((PooledCredential.from_dict(PROVIDER, r) for r in rows), key=lambda e: e.priority)
    if len({e.id for e in entries}) != len(entries):
        raise HTTPException(409, 'duplicate_ids')
    return entries


def _view(entries):
    return _INSTANCE + ':' + ','.join(e.id for e in entries)


def _verify(entries, view, row_id=None):
    if view != _view(entries) or (row_id is not None and not any(e.id == row_id for e in entries)):
        raise HTTPException(409, 'stale_view')


def _display(e):
    # JWT claims are display hints only. Never serialize a pool row, raw label or usage body.
    claims = auth._decode_jwt_claims(e.access_token or '') or {}
    plan = (claims.get('https://api.openai.com/auth') or {}).get('chatgpt_plan_type')
    plans = {'prolite': 'Pro Lite', 'plus': 'Plus', 'pro': 'Pro', 'free': 'Free', 'team': 'Team',
             'edu': 'Edu', 'business': 'Business', 'enterprise': 'Enterprise', 'go': 'Go'}
    email = (claims.get('https://api.openai.com/profile') or {}).get('email') or claims.get('email') or ''
    local = email.split('@')[0] if isinstance(email, str) and '@' in email else ''
    hint = (local[:1] + '•••' + (local[-3:] if len(local) >= 7 else '')) if local else 'Codex'
    return plans.get(str(plan).lower(), 'Codex'), hint


def _removable(entries, eligible, ident):
    return len(entries) > 1 and (not eligible or any(e.id != ident for e in eligible))


@router.get('/accounts')
def accounts():
    entries = _entries()
    eligible = eligible_pool_entries(entries)
    strategy = get_pool_strategy(PROVIDER)
    result = []
    for index, e in enumerate(entries):
        plan, hint = _display(e)
        until = _exhausted_until(e, sole_credential=len(entries) == 1)
        ready = any(r.id == e.id for r in eligible)
        reset = int(until) if until and until > time.time() else None
        result.append(dict(id=e.id, position=index, hint=hint, plan=plan,
                           state='ready' if ready else ('cooldown' if reset else 'unavailable'),
                           reset=reset, removable=_removable(entries, eligible, e.id)))
    return dict(view=_view(entries), strategy=strategy, accounts=result,
                next=eligible[0].id if eligible and strategy == 'fill_first' else None)


def _changed():
    try:
        broadcast_plugin_event(ID, 'pool.changed', {})
    except Exception:
        pass  # The durable write is authoritative. The UI also re-reads on focus and a timer.
    return {'ok': True}


def _editable(view):
    _verify(_entries(), view)
    pool = load_pool(PROVIDER)
    _verify(pool.entries(), view)
    return pool


def _check_saved(expected):
    actual = _entries()
    if [r.id for r in actual] != expected or [r.priority for r in actual] != list(range(len(expected))):
        raise HTTPException(409, 'recheck_pool')


@router.post('/move')
def move(body: Move):
    with auth._auth_store_lock():
        if get_pool_strategy(PROVIDER) != 'fill_first':
            raise HTTPException(409, 'not_fill_first')
        pool = _editable(body.view)
        ids = [e.id for e in pool.entries()]
        if body.id not in ids or body.position >= len(ids):
            raise HTTPException(409, 'stale_view')
        ids.remove(body.id)
        ids.insert(body.position, body.id)
        if pool.move_entry(body.id, body.position) is None:
            raise HTTPException(409, 'stale_view')
        _check_saved(ids)
    return _changed()


@router.post('/remove')
def remove(body: Remove):
    with auth._auth_store_lock():
        pool = _editable(body.view)
        rows = pool.entries()
        _verify(rows, body.view, body.id)
        if not _removable(rows, eligible_pool_entries(rows), body.id):
            raise HTTPException(409, 'last_usable')
        index = next(i for i, r in enumerate(rows, 1) if r.id == body.id)
        removed = pool.remove_index(index)
        if not removed or removed.id != body.id:
            raise HTTPException(409, 'recheck_pool')
        release_removed_source(PROVIDER, removed)
        _check_saved([r.id for r in rows if r.id != body.id])
    return _changed()


_usage_lock = threading.Lock()
_cache = {}
_fetching = set()
_slots = threading.BoundedSemaphore(3)


@router.post('/usage')
def usage(body: Target):
    rows = _entries()
    _verify(rows, body.view, body.id)
    entry = next(e for e in rows if e.id == body.id)
    if not entry.access_token or entry.auth_type != AUTH_TYPE_OAUTH or (entry.base_url or BASE).rstrip('/') != BASE:
        return {'windows': [], 'status': 'unavailable'}
    key = (entry.id, _codex_principal_identity(entry.access_token))
    with _usage_lock:
        now = time.monotonic()
        for old in [k for k, val in _cache.items() if now >= val[0]]:
            del _cache[old]
        if key in _cache:
            return _cache[key][1]
        if key in _fetching or not _slots.acquire(blocking=False):
            return {'windows': [], 'status': 'busy'}
        _fetching.add(key)
    try:
        # Fixed official endpoint only. No balance reset, token refresh or inference request.
        data = _fetch_codex_account_usage_read_only(base_url=BASE, api_key=entry.access_token)
        windows = []
        for w in data.windows if data else []:
            if w.used_percent is None or not math.isfinite(w.used_percent):
                continue
            windows.append(dict(kind='weekly' if w.label == 'Weekly' else 'session',
                                left=round(max(0, min(100, 100 - w.used_percent)), 1),
                                reset=int(w.reset_at.timestamp()) if w.reset_at else None))
        result = dict(windows=windows, status='ok' if windows else 'unavailable')
    except httpx.HTTPStatusError as ex:
        result = dict(windows=[], status='auth' if ex.response.status_code == 401 else 'unavailable')
    except Exception:
        result = dict(windows=[], status='unavailable')
    finally:
        with _usage_lock:
            _fetching.discard(key)
            _slots.release()
    result['at'] = int(time.time())
    with _usage_lock:
        if len(_cache) < 128:
            _cache[key] = (time.monotonic() + 60, result)
    return result


# Only one device grant per instance. The initiating tab owns an unguessable ticket.
# Polling and exchange run in Hermes' existing auth client; only a short-lived user
# code is sent to the tab, never the device_auth_id or any OAuth tokens.
_login_lock = threading.Lock()
_login = None


def _save_new(tokens, view):
    token = tokens.get('access_token')
    principal = _codex_principal_identity(token)
    if not principal or not tokens.get('refresh_token'):
        return 'invalid'
    with auth._auth_store_lock():
        pool = _editable(view)
        rows = pool.entries()
        if any(_codex_principal_identity(e.access_token) == principal for e in rows):
            return 'duplicate'
        entry = PooledCredential(
            provider=PROVIDER, id=uuid.uuid4().hex[:12], label='Codex ' + uuid.uuid4().hex[:4],
            auth_type=AUTH_TYPE_OAUTH, priority=len(rows), source=SOURCE_MANUAL_DEVICE_CODE,
            access_token=token, refresh_token=tokens['refresh_token'], base_url=BASE,
            last_refresh=datetime.now(timezone.utc).isoformat(),
        )
        pool.add_entry(entry)
        _check_saved([e.id for e in rows] + [entry.id])
        if not rows:
            auth.mark_provider_active_if_unset(PROVIDER)
    _changed()
    return 'added'


def _expired(job):
    return time.monotonic() >= job['deadline']


def _cancel(job, state):
    job.update(cancelled=True, state=state)
    if job.get('session'):
        job['session']['cancelled'] = True


def _worker(job, sess):
    try:
        answer = oauth._codex_poll_authorization(httpx, sess, 'pool-login')
        with _login_lock:
            if job['cancelled'] or answer is oauth._CANCELLED:
                return
            if not answer or _expired(job):
                _cancel(job, 'expired')
                return
        tokens = oauth._codex_exchange_tokens(httpx, answer)
        with _login_lock:
            if job['cancelled'] or _expired(job):
                return
            job['state'] = _save_new(tokens, job['view'])
    except Exception:
        with _login_lock:
            if not job['cancelled']:
                job['state'] = 'failed'
    finally:
        with _login_lock:
            job.pop('session', None)


@router.post('/login/start')
def start(body: Start):
    global _login
    _verify(_entries(), body.view)
    with _login_lock:
        if _login and _login['state'] == 'pending':
            if not _expired(_login):
                raise HTTPException(409, 'login_in_progress')
            _cancel(_login, 'expired')
        job = dict(state='pending', ticket=secrets.token_urlsafe(32), cancelled=False,
                   view=body.view, deadline=time.monotonic() + 45)
        _login = job
    try:
        data = oauth._codex_request_user_code(httpx)
        ttl = min(oauth._CODEX_EXPIRES_IN, int(data.get('expires_in') or oauth._CODEX_EXPIRES_IN))
        sess = dict(device_auth_id=data['device_auth_id'], user_code=data['user_code'],
                    expires_in=ttl, interval=data['interval'])
        with _login_lock:
            if job['cancelled'] or _expired(job):
                raise RuntimeError('expired')
            job.update(deadline=time.monotonic() + ttl, session=sess)
            context = contextvars.copy_context()
            threading.Thread(target=context.run, args=(_worker, job, sess), daemon=True,
                             name='codex-pool-signin').start()
        return dict(ticket=job['ticket'], code=data['user_code'], expires=int(time.time()) + ttl)
    except Exception:
        with _login_lock:
            _cancel(job, 'failed')
        raise HTTPException(502, 'device_flow_unavailable') from None


def _status(body, cancel=False):
    with _login_lock:
        if not _login or not secrets.compare_digest(_login['ticket'].encode(), body.ticket.encode()):
            raise HTTPException(404, 'unknown_login')
        if _login['state'] == 'pending':
            if cancel:
                _cancel(_login, 'cancelled')
            elif _expired(_login):
                _cancel(_login, 'expired')
        return {'state': _login['state']}


@router.post('/login/status')
def status(body: Ticket):
    return _status(body)


@router.post('/login/cancel')
def cancel(body: Ticket):
    return _status(body, cancel=True)
