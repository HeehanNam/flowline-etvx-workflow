import importlib.util
import json
import os
from pathlib import Path
import threading
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
import unittest
from unittest.mock import patch

import local_llm
import llm_profiles

spec = importlib.util.spec_from_file_location('ai_app', Path(__file__).resolve().parents[1] / 'app.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class LocalAiTests(unittest.TestCase):
    def test_ui_settings_keep_key_server_side_and_isolate_clients(self):
        response = self.client.post('/api/ai/settings', json={'url': 'https://ai.example/v1', 'key': 'test-secret', 'model': 'm'})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('test-secret', response.get_data(as_text=True))
        with self.client.session_transaction() as stored:
            self.assertNotIn('key', stored)
            token = stored['llm_settings']
        self.assertEqual(local_llm.SETTINGS[token]['key'], 'test-secret')
        self.client.post('/api/ai/settings', json={'url': 'https://ai.example/v1', 'key': ''})
        self.assertTrue(self.client.get('/api/ai/settings').json['hasKey'])
        with patch.dict(os.environ, {'FLOWLINE_LLM_API_KEY': 'environment-secret'}):
            response = self.client.post('/api/ai/settings', json={'url': 'https://another.example/v1'})
            self.assertFalse(response.json['hasKey'])
        other = module.app.test_client()
        with other.session_transaction() as stored:
            stored['display_user'] = {'name': 'other'}
        with patch.dict(os.environ, {'FLOWLINE_LLM_URL': 'http://127.0.0.1:11434/v1'}):
            self.assertEqual(other.get('/api/ai/settings').json['baseUrl'], 'http://127.0.0.1:11434/v1')

    def test_settings_validation_and_origin(self):
        self.assertEqual(module.app.test_client().post('/api/ai/settings', json={}).status_code, 401)
        self.assertEqual(self.client.post('/api/ai/settings', json={}, headers={'Origin': 'https://other.example'}).status_code, 403)
        for payload in ({'url': 'file:///etc/passwd'}, {'url': 'https://ai.example/v1', 'key': 'x\r\ny'}, []):
            self.assertEqual(self.client.post('/api/ai/settings', json=payload).status_code, 400)

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        profile_path = patch.object(llm_profiles, 'PROFILE_PATH', Path(temporary.name) / 'llm_profiles.json')
        profile_path.start()
        self.addCleanup(profile_path.stop)
        self.client = module.app.test_client()
        with self.client.session_transaction() as session:
            session['display_user'] = {'name': 'tester'}

    def test_profiles_persist_select_and_delete_without_exposing_key(self):
        first = self.client.post('/api/ai/profiles', json={'name': 'AI A', 'url': 'https://a.example/v1', 'key': 'profile-secret', 'model': 'a'}).json
        identifier = first['selectedId']
        self.assertNotIn('profile-secret', json.dumps(first))
        self.assertTrue(first['profiles'][0]['hasKey'])
        saved = json.loads(llm_profiles.PROFILE_PATH.read_text(encoding='utf-8'))
        self.assertEqual(saved['profiles'][0]['key'], 'profile-secret')
        # New browser session stands in for reconnecting after server restart.
        other = module.app.test_client()
        with other.session_transaction() as current:
            current['display_user'] = {'name': 'other'}
        self.assertEqual(len(other.get('/api/ai/profiles').json['profiles']), 1)
        self.assertEqual(other.post('/api/ai/profiles', json={'action': 'select', 'id': identifier}).status_code, 200)
        self.assertEqual(other.get('/api/ai/settings').json['baseUrl'], 'https://a.example/v1')
        self.assertEqual(self.client.post('/api/ai/profiles', json={'id': identifier, 'name': 'renamed', 'url': 'https://a.example/v1', 'model': 'b'}).status_code, 200)
        self.assertEqual(llm_profiles.load()[0]['key'], 'profile-secret')
        self.client.post('/api/ai/profiles', json={'id': identifier, 'name': 'renamed', 'url': 'https://b.example/v1'})
        self.assertEqual(llm_profiles.load()[0]['key'], '')
        self.assertEqual(self.client.get('/data/llm_profiles.json').status_code, 404)
        self.assertEqual(self.client.delete('/api/ai/profiles', json={'id': identifier}).json['profiles'], [])
        self.assertEqual(other.get('/api/ai/settings').status_code, 400)

    def test_corrupt_profile_file_is_not_overwritten(self):
        llm_profiles.PROFILE_PATH.write_text('broken', encoding='utf-8')
        response = self.client.post('/api/ai/profiles', json={'name': 'a', 'url': 'https://a.example/v1'})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(llm_profiles.PROFILE_PATH.read_text(), 'broken')

    def test_profile_write_requires_identity_and_same_origin(self):
        self.assertEqual(module.app.test_client().post('/api/ai/profiles', json={}).status_code, 401)
        self.assertEqual(self.client.post('/api/ai/profiles', json={}, headers={'Origin': 'https://other.example'}).status_code, 403)

    def test_auth_origin_and_input(self):
        self.assertEqual(module.app.test_client().post('/api/ai/generate', json={}).status_code, 401)
        self.assertEqual(self.client.post('/api/ai/generate', json={}, headers={'Origin': 'https://other.example'}).status_code, 403)
        for payload in ([], {}, {'model': 'm', 'prompt': 'x', 'context': 'x' * 16001}):
            self.assertEqual(self.client.post('/api/ai/generate', json=payload).status_code, 400)

    def test_mock_generation_and_no_context_leak(self):
        with patch.object(local_llm, 'configuration', return_value=('http://127.0.0.1:1234/v1', 'm')):
            with patch.object(local_llm, 'upstream', return_value={'choices': [{'message': {'content': '<script>draft</script>'}}]}) as upstream:
                response = self.client.post('/api/ai/generate', json={'model': 'm', 'prompt': '절차 제안'})
                self.assertEqual(response.status_code, 200)
                payload = upstream.call_args.args[2]
                self.assertEqual(payload['messages'][1]['content'], '절차 제안')
                self.assertFalse(payload['stream'])
                self.assertEqual(response.json['answer'], '<script>draft</script>')

    def test_busy_and_invalid_response(self):
        local_llm.BUSY.acquire()
        try:
            self.assertEqual(self.client.post('/api/ai/generate', json={'model': 'm', 'prompt': 'x'}).status_code, 429)
        finally:
            local_llm.BUSY.release()
        with patch.object(local_llm, 'configuration', return_value=('http://127.0.0.1/v1', 'm')):
            with patch.object(local_llm, 'upstream', return_value={'choices': []}):
                self.assertEqual(self.client.post('/api/ai/generate', json={'model': 'm', 'prompt': 'x'}).status_code, 502)
        self.assertFalse(local_llm.BUSY.locked())

    def test_configured_gateway_not_restricted_by_ip_class(self):
        for base in ('https://203.0.113.10/v1', 'https://ai.corporate.example/v1', 'http://127.0.0.1:11434/v1'):
            with patch.dict(os.environ, {'FLOWLINE_LLM_URL': base}):
                self.assertEqual(local_llm.configuration()[0], base)

    def test_invalid_endpoint_rejected(self):
        for base in ('file:///etc/passwd', 'https://user:secret@example.com/v1', 'https://example.com/v1?key=secret', 'https://example.com/v1#fragment', 'http://example.com:0/v1'):
            with patch.dict(os.environ, {'FLOWLINE_LLM_URL': base}):
                with self.assertRaises(ValueError):
                    local_llm.configuration()

    def test_real_http_adapter_and_no_redirect(self):
        received = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                if self.path.endswith('/redirect'):
                    self.send_response(302)
                    self.send_header('Location', 'https://example.com')
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(b'{"data":[{"id":"offline-model"}]}')

            def do_POST(self):
                received.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'choices': [{'message': {'content': 'offline draft'}}]}).encode())

        server = HTTPServer(('127.0.0.1', 0), Handler)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            base = 'http://127.0.0.1:%s/v1' % server.server_port
            with patch.dict(os.environ, {'FLOWLINE_LLM_URL': base}):
                response = self.client.get('/api/ai/models')
                self.assertEqual(response.json['models'], ['offline-model'])
                response = self.client.post('/api/ai/generate', json={'model': 'offline-model', 'prompt': 'draft', 'context': 'selected task'})
                self.assertEqual(response.json['answer'], 'offline draft')
                self.assertIn('selected task', received[0]['messages'][1]['content'])
                with self.assertRaises(local_llm.HTTPError):
                    local_llm.upstream(base, '/redirect')
        finally:
            server.shutdown()
            server.server_close()
            worker.join()


if __name__ == '__main__':
    unittest.main()
