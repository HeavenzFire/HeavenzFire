import unittest
from server import ollama_payload, ollama_to_openai, select_provider

class RoutingTests(unittest.TestCase):
    def test_prefixes(self):
        self.assertEqual(select_provider("ollama/qwen2.5:3b"),("ollama","qwen2.5:3b"))
        self.assertEqual(select_provider("vllm/meta-llama/model"),("vllm","meta-llama/model"))
        self.assertEqual(select_provider("vllm:local"),("vllm","local"))
    def test_default(self):
        provider,model=select_provider("plain-model")
        self.assertIn(provider,("ollama","vllm")); self.assertEqual(model,"plain-model")

class AdapterTests(unittest.TestCase):
    def test_request(self):
        got=ollama_payload({"messages":[{"role":"user","content":"hi"}],"temperature":0.2,"max_tokens":32},"qwen")
        self.assertEqual(got["model"],"qwen"); self.assertFalse(got["stream"])
        self.assertEqual(got["options"],{"temperature":0.2,"num_predict":32})
    def test_empty_messages(self):
        with self.assertRaises(ValueError): ollama_payload({"messages":[]},"qwen")
    def test_response(self):
        got=ollama_to_openai({"message":{"role":"assistant","content":"hi"},"prompt_eval_count":3,"eval_count":2},"ollama/qwen")
        self.assertEqual(got["object"],"chat.completion")
        self.assertEqual(got["choices"][0]["message"]["content"],"hi")
        self.assertEqual(got["usage"]["total_tokens"],5)
if __name__=="__main__": unittest.main()
