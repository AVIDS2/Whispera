import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import numpy as np
from . import custom_speech as api


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = self.rfile.read(int(self.headers['Content-Length']))
        self.server.calls.append((self.path, self.headers.get('Authorization'), data))
        if self.path.startswith('/redirect'):
            self.send_response(307)
            self.send_header('Location', '/never')
            self.end_headers()
            return
        self.send_response(200)
        if self.path.endswith('/speech'):
            self.send_header('Content-Type', getattr(self.server, 'mime', 'audio/pcm'))
            self.end_headers()
            self.wfile.write(b'RIFFbad' if b'bad-model' in data else b'\x00\x40\x00\xc0' * 1024)
        else:
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({'text': '你好'}).encode())


class CustomSpeech(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.calls = []
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.base = 'http://127.0.0.1:%d' % self.server.server_port
        self.params = dict(model='mock', secret='fixture-only', baseUrl=self.base + '/v1/', voice='test')
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(api, 'ROOT', Path(tmp.name)))

    def test_profile_routing(self):
        for kind in ("asr", "tts"):
            with patch.dict(os.environ, QILO_VOICE_MODE="local"), patch.object(api, "load") as load:
                self.assertIsNone(api.configured(kind))
                load.assert_not_called()
            for mode in ("cloud", "balanced"):
                with patch.dict(os.environ, QILO_VOICE_MODE=mode):
                    with self.assertRaisesRegex(RuntimeError, "Missing "+kind):
                        api.configured(kind)
        self.assertFalse(self.server.calls)

    def test_sample_rate_negotiation(self):
        self.server.mime = "audio/pcm;rate=44100;channels=1"
        result = api.settings(dict(self.params, kind="tts", op="apply"))
        self.assertEqual(result["rate"], 44100)
        self.assertNotIn("secret", result)
        adapter = api.configured("tts")
        self.assertEqual(adapter.sample_rate(), 44100)
        self.assertTrue(list(adapter.stream_tts("ok")))
        for mime in ("audio/pcm;rate=24000", "audio/pcm;rate=240000", "audio/pcm;channels=2"):
            self.server.mime = mime
            with self.assertRaises(ValueError):
                list(adapter.stream_tts("test"))

    def test_recognize(self):
        adapter = api.ApiSpeech('asr', api.config('asr', self.params))
        self.assertEqual(adapter.transcribe(np.zeros(16000)), '你好')
        path, auth, data = self.server.calls.pop()
        self.assertEqual((path, auth), ('/v1/audio/transcriptions', 'Bearer fixture-only'))
        self.assertIn(b'RIFF', data)
        self.assertIn(b'name="model"\r\n\r\nmock', data)

    def test_synthesize(self):
        adapter = api.ApiSpeech('tts', api.config('tts', self.params))
        chunks = list(adapter.stream_tts('你好'))
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[0][:2].tolist(), [.5, -.5])
        path, auth, data = self.server.calls.pop()
        self.assertEqual(path, '/v1/audio/speech')
        self.assertEqual(json.loads(data), dict(model='mock', input='你好', voice='test', response_format='pcm'))
        adapter.model = 'bad-model'
        with self.assertRaises(ValueError):
            list(adapter.stream_tts('test'))

    def test_no_redirect_or_key_reuse(self):
        for url in ('http://example.org/v1', 'https://key@localhost', 'https://example.org/v1?secret=x'):
            with self.assertRaises(ValueError):
                api.config('asr', dict(self.params, baseUrl=url))
        with self.assertRaises(ValueError):
            api.config('tts', dict(self.params, baseUrl=self.base+'/other', secret=''), self.params)
        with self.assertRaises(ValueError):
            api.settings(dict(self.params, kind='tts', op='apply', baseUrl=self.base+'/redirect'))
        self.assertEqual(len(self.server.calls), 1)
        self.assertIsNone(api.load('tts'))

    @unittest.skipUnless(os.name == 'nt', 'DPAPI')
    def test_profile_isolation(self):
        m = dict(self.params, kind='tts')
        self.assertIn('ms', api.settings(dict(m, op='test')))
        self.assertIsNone(api.load('tts'))
        saved = api.settings(dict(m, op='apply'))
        self.assertNotIn('secret', saved)
        self.assertNotIn(m['secret'], (api.ROOT/'tts.profile').read_text())
        self.assertIsNone(api.configured('asr'))
        self.assertEqual(api.configured('tts').model, 'mock')
        with self.assertRaises(ValueError):
            api.settings(dict(m, op='apply', model='bad-model'))
        self.assertEqual(saved, api.settings(dict(kind='tts', op='read')))
        self.assertEqual({}, api.settings(dict(kind='tts', op='remove')))
        self.assertIsNone(api.configured('tts'))
