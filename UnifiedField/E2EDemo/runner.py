#!/usr/bin/env python3
"""Local, stdlib-only request -> Ollama -> ComfyUI/HF -> Forge inbox runner."""
from __future__ import annotations
import argparse, base64, hashlib, json, math, os, shutil, sys, time, urllib.parse, urllib.request, uuid
from pathlib import Path

REQUEST = ("Create a character portrait for Human Forge: adult woman, long dark hair "
           "with purple highlights, violet eyes, studio light, neutral background. Save all assets.")
OLLAMA_URL = "http://127.0.0.1:11434"
COMFY_URL = "http://127.0.0.1:8188"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"

def positive_env_int(name, default):
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(name + " must be a positive integer") from exc
    if value <= 0:
        raise ValueError(name + " must be a positive integer")
    return value

def positive_env_float(name, default):
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError as exc:
        raise ValueError(name + " must be a positive number") from exc
    if not math.isfinite(value) or value <= 0:
        raise ValueError(name + " must be a finite positive number")
    return value

def lcm_enabled():
    return os.environ.get("COMFY_LCM", "").strip() == "1"

def comfy_settings():
    enabled = lcm_enabled()
    return {
        "width": positive_env_int("COMFY_WIDTH", 512),
        "height": positive_env_int("COMFY_HEIGHT", 768),
        "steps": positive_env_int("COMFY_STEPS", 6 if enabled else 20),
        "cfg": positive_env_float("COMFY_CFG", 1.5 if enabled else 7.0),
        "seed": positive_env_int("COMFY_SEED", int(time.time()) % 2147483647),
        "lcm": enabled,
        "lora": os.environ.get("COMFY_LCM_LORA", "LCM-SD15.safetensors").strip(),
    }

def comfy_dimensions():
    settings = comfy_settings()
    return settings["width"], settings["height"], settings["steps"]

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def sha256(data):
    return hashlib.sha256(data).hexdigest()

def request_bytes(url, payload=None, headers=None, timeout=15):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers or {},
                                 method="GET" if payload is None else "POST")
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read(), response.headers.get("Content-Type", "")

def image_kind(data):
    if len(data) <= 10000:
        return None
    if data.startswith(PNG_MAGIC):
        return "png"
    if data.startswith(JPEG_MAGIC):
        return "jpg"
    return None

def valid_image(data):
    return image_kind(data) is not None

def append_event(path, event, previous):
    sequence = 0
    if path.exists():
        with path.open("r", encoding="utf-8") as stream:
            sequence = sum(1 for _ in stream)
    entry = {"sequence": sequence, "previous_hash": previous, "event": event}
    entry["entry_hash"] = sha256(canonical(entry))
    with path.open("a", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(entry, sort_keys=True, ensure_ascii=False) + "\n")
    return entry["entry_hash"]

def verify_ledger(path):
    previous = "0" * 64
    try:
        with path.open("r", encoding="utf-8") as stream:
            for sequence, line in enumerate(stream):
                entry = json.loads(line)
                supplied = entry.pop("entry_hash")
                if entry.get("sequence") != sequence or entry.get("previous_hash") != previous:
                    return False, "ledger sequence/parent mismatch"
                if supplied != sha256(canonical(entry)):
                    return False, "ledger hash mismatch"
                previous = supplied
        return True, "ledger chain valid"
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return False, "ledger unreadable: " + str(exc)

def ollama_reason(request_text):
    model = os.environ.get("OLLAMA_MODEL", "qwen2.5:3b")
    body, _ = request_bytes(OLLAMA_URL + "/api/generate",
        {"model": model, "prompt": "Expand this request into one detailed image-generation prompt. Return only the prompt:\n" + request_text,
         "stream": False, "keep_alive": 0}, timeout=120)
    prompt = str(json.loads(body.decode("utf-8")).get("response", "")).strip()
    if not prompt:
        raise RuntimeError("Ollama returned an empty prompt")
    # Optional fixed prompt makes A/B image benchmarking repeatable while
    # retaining the measured Ollama request in the reasoning stage.
    prompt = os.environ.get("COMFY_PROMPT_OVERRIDE", "").strip() or prompt
    return prompt, "OLLAMA", model

def comfy_workflow(prompt):
    checkpoint = os.environ.get("COMFY_CHECKPOINT", "").strip()
    if not checkpoint:
        raise RuntimeError("COMFY_CHECKPOINT is not set")
    settings = comfy_settings()
    model_ref, clip_ref = ["1", 0], ["1", 1]
    workflow = {
      "1":{"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":checkpoint}},
      "2":{"class_type":"CLIPTextEncode","inputs":{"text":prompt,"clip":clip_ref}},
      "3":{"class_type":"CLIPTextEncode","inputs":{"text":"low quality, blurry, distorted, extra fingers","clip":clip_ref}},
      "4":{"class_type":"EmptyLatentImage","inputs":{"width":settings["width"],"height":settings["height"],"batch_size":1}},
      "5":{"class_type":"KSampler","inputs":{"seed":settings["seed"],"steps":settings["steps"],"cfg":settings["cfg"],
        "sampler_name":"euler","scheduler":"normal","denoise":1,"model":model_ref,
        "positive":["2",0],"negative":["3",0],"latent_image":["4",0]}},
      "6":{"class_type":"VAEDecode","inputs":{"samples":["5",0],"vae":["1",2]}},
      "7":{"class_type":"SaveImage","inputs":{"filename_prefix":"heavenzfire_e2e","images":["6",0]}}
    }
    if settings["lcm"]:
        if not settings["lora"]:
            raise RuntimeError("COMFY_LCM_LORA must name an installed LCM LoRA")
        workflow["8"] = {"class_type":"LoraLoader","inputs":{
            "lora_name":settings["lora"],"strength_model":1.0,"strength_clip":1.0,
            "model":["1",0],"clip":["1",1]}}
        workflow["2"]["inputs"]["clip"] = ["8",1]
        workflow["3"]["inputs"]["clip"] = ["8",1]
        workflow["5"]["inputs"]["model"] = ["8",0]
    return workflow

def comfy_image(prompt):
    body, _ = request_bytes(COMFY_URL + "/prompt", {"prompt":comfy_workflow(prompt)}, timeout=30)
    prompt_id = json.loads(body.decode("utf-8"))["prompt_id"]
    deadline = time.time() + 180
    while time.time() < deadline:
        time.sleep(1)
        history, _ = request_bytes(COMFY_URL + "/history/" + urllib.parse.quote(prompt_id), timeout=15)
        outputs = json.loads(history.decode("utf-8")).get(prompt_id, {}).get("outputs", {})
        for node in outputs.values():
            for item in node.get("images", []):
                query = urllib.parse.urlencode({"filename":item["filename"],
                    "subfolder":item.get("subfolder",""),"type":item.get("type","output")})
                data, _ = request_bytes(COMFY_URL + "/view?" + query, timeout=60)
                if valid_image(data):
                    return data, "LOCAL_COMFYUI"
                raise RuntimeError("ComfyUI returned an invalid/placeholder image")
    raise TimeoutError("ComfyUI image generation timed out")

def online_image(prompt):
    endpoint = os.environ.get("HF_ONLINE_IMAGE_URL", "").strip()
    key = os.environ.get("HF_ONLINE_IMAGE_KEY", "").strip()
    model = os.environ.get("HF_ONLINE_IMAGE_MODEL", "").strip()
    if not (endpoint and key and model):
        raise RuntimeError("online image fallback is not fully configured")
    data, content_type = request_bytes(endpoint, {"model":model,"prompt":prompt},
        {"Authorization":"Bearer " + key,"Content-Type":"application/json"}, timeout=180)
    if "json" in content_type.lower():
        obj = json.loads(data.decode("utf-8"))
        encoded = obj.get("image_base64") or obj.get("b64")
        if encoded:
            data = base64.b64decode(encoded)
        elif obj.get("image_url"):
            data, _ = request_bytes(obj["image_url"], timeout=90)
        else:
            raise RuntimeError("online JSON must contain image_base64, b64, or image_url")
    if not valid_image(data):
        raise RuntimeError("online endpoint returned an invalid/placeholder image")
    return data, "ONLINE"

def generate_image(prompt):
    try:
        return comfy_image(prompt)
    except Exception as local_error:
        try:
            return online_image(prompt)
        except Exception as online_error:
            raise RuntimeError("local ComfyUI failed (" + str(local_error) +
                "); online fallback unavailable/failed (" + str(online_error) + ")")

def probe():
    report = {"ollama":{"reachable":False,"models":[]},"comfyui":{"reachable":False},
      "checkpoint_env_set":bool(os.environ.get("COMFY_CHECKPOINT","").strip()),
      "online_lane_configured":all(os.environ.get(k,"").strip() for k in
        ("HF_ONLINE_IMAGE_URL","HF_ONLINE_IMAGE_KEY","HF_ONLINE_IMAGE_MODEL"))}
    try:
        data, _ = request_bytes(OLLAMA_URL + "/api/tags", timeout=5)
        report["ollama"]["reachable"] = True
        report["ollama"]["models"] = [m.get("name") for m in json.loads(data.decode("utf-8")).get("models",[])]
    except Exception as exc:
        report["ollama"]["error"] = str(exc)
    try:
        request_bytes(COMFY_URL + "/system_stats", timeout=5)
        report["comfyui"]["reachable"] = True
    except Exception as exc:
        report["comfyui"]["error"] = str(exc)
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0 if report["ollama"]["reachable"] else 2

def run_pipeline(root, reason_backend=None, image_backend=None, run_id=None):
    started = time.perf_counter()
    root = Path(root).resolve()
    run_id = run_id or (time.strftime("%Y%m%dT%H%M%SZ",time.gmtime()) + "-" + uuid.uuid4().hex[:8])
    run_dir, forge_dir = root/"runs"/run_id, root/"forge_inbox"/run_id
    run_dir.mkdir(parents=True, exist_ok=False)
    ledger, previous = run_dir/"ledger.jsonl", "0"*64
    result = {"schema":"heavenzfire.e2e.result.v1","run_id":run_id,"request":REQUEST,
      "status":"ABSTAIN","reason_backend":None,"image_source":None,
      "forge_inbox_staged":False,"glb_produced":False,
      "reason_ms":0.0,"image_ms":0.0,"forge_ms":0.0,"total_ms":0.0}
    def persist():
        result["total_ms"] = round((time.perf_counter()-started)*1000, 3)
        (run_dir/"result.json").write_text(json.dumps(result,indent=2,sort_keys=True)+"\n",encoding="utf-8")
        return result
    previous = append_event(ledger, {"step":"request","request":REQUEST}, previous)
    stage_started = time.perf_counter()
    try:
        print("[E2E] Starting Ollama reasoning...", flush=True)
        prompt, backend, model = (reason_backend or ollama_reason)(REQUEST)
        if not str(prompt).strip():
            raise RuntimeError("reason backend returned an empty prompt")
        result.update({"prompt":str(prompt).strip(),"reason_backend":backend,"reason_model":model})
        previous = append_event(ledger, {"step":"reason","backend":backend,"model":model,
            "prompt":str(prompt).strip()}, previous)
    except Exception as exc:
        result.update({"status":"ABSTAIN","reason":"reason step failed: " + str(exc)})
        append_event(ledger, {"step":"reason","status":"ABSTAIN","error":str(exc)}, previous)
        result["reason_ms"] = round((time.perf_counter()-stage_started)*1000, 3)
        return persist()
    result["reason_ms"] = round((time.perf_counter()-stage_started)*1000, 3)
    stage_started = time.perf_counter()
    try:
        settings = comfy_settings()
        print(f"[E2E] Starting image generation ({settings['width']}x{settings['height']}, {settings['steps']} steps, LCM={settings['lcm']})...", flush=True)
        data, source = (image_backend or generate_image)(result["prompt"])
        kind = image_kind(data)
        if not kind:
            raise ValueError("image failed PNG/JPEG magic and >10000-byte validation")
        image_path = run_dir/("portrait."+kind)
        image_path.write_bytes(data)
        digest = sha256(data)
        result.update({"image_source":source,"portrait_file":image_path.name,
                       "portrait_sha256":digest,"image_valid":True})
        previous = append_event(ledger, {"step":"image","source":source,
            "file":image_path.name,"sha256":digest}, previous)
    except Exception as exc:
        result.update({"status":"FAIL","reason":"image step failed: " + str(exc)})
        append_event(ledger, {"step":"image","status":"FAIL","error":str(exc)}, previous)
        result["image_ms"] = round((time.perf_counter()-stage_started)*1000, 3)
        return persist()
    result["image_ms"] = round((time.perf_counter()-stage_started)*1000, 3)
    stage_started = time.perf_counter()
    try:
        forge_dir.mkdir(parents=True, exist_ok=False)
        shutil.copy2(image_path, forge_dir/image_path.name)
        manifest = {"schema":"heavenzfire.forge-inbox.v1","run_id":run_id,
          "image":image_path.name,"sha256":digest,"prompt":result["prompt"],"glb_produced":False}
        (forge_dir/"manifest.json").write_text(json.dumps(manifest,indent=2,sort_keys=True)+"\n",encoding="utf-8")
        result.update({"forge_inbox_staged":True,"forge_manifest":"forge_inbox/"+run_id+"/manifest.json"})
        previous = append_event(ledger, {"step":"forge_inbox","staged":True,
            "sha256":digest,"glb_produced":False}, previous)
        result["status"] = "PASS" if backend == "OLLAMA" else "ABSTAIN"
        if backend != "OLLAMA":
            result["reason"] = "reason backend was not Ollama; PASS criteria not met"
    except Exception as exc:
        result.update({"status":"FAIL","reason":"Forge inbox staging failed: " + str(exc)})
        append_event(ledger, {"step":"forge_inbox","status":"FAIL","error":str(exc)}, previous)
    result["forge_ms"] = round((time.perf_counter()-stage_started)*1000, 3)
    return persist()

def verify_run(root, run_id):
    root = Path(root).resolve()
    run_dir = root/"runs"/run_id
    try:
        result = json.loads((run_dir/"result.json").read_text(encoding="utf-8"))
    except Exception as exc:
        return False, "result unreadable: " + str(exc)
    ok, message = verify_ledger(run_dir/"ledger.jsonl")
    if not ok:
        return False, message
    name = result.get("portrait_file")
    if not name:
        return False, "no saved portrait"
    try:
        data = (run_dir/name).read_bytes()
    except OSError as exc:
        return False, "portrait unreadable: " + str(exc)
    if not valid_image(data) or sha256(data) != result.get("portrait_sha256"):
        return False, "portrait invalid or SHA-256 mismatch"
    forge = root/"forge_inbox"/run_id
    try:
        manifest = json.loads((forge/"manifest.json").read_text(encoding="utf-8"))
        staged = (forge/name).read_bytes()
    except Exception as exc:
        return False, "Forge inbox artifact missing: " + str(exc)
    if (not result.get("forge_inbox_staged") or manifest.get("sha256") != sha256(data)
        or sha256(staged) != sha256(data) or manifest.get("glb_produced") is not False):
        return False, "Forge inbox manifest/image mismatch"
    if result.get("reason_backend") != "OLLAMA":
        return False, "reason backend is not Ollama"
    if result.get("status") != "PASS":
        return False, "run status is not PASS"
    return True, "ledger chain and saved image/Forge inbox verified"

def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",default=".",help="local output root (default: current directory)")
    sub = parser.add_subparsers(dest="command",required=True)
    sub.add_parser("probe")
    sub.add_parser("run")
    v = sub.add_parser("verify"); v.add_argument("run_id")
    args = parser.parse_args(argv)
    if args.command == "probe":
        return probe()
    if args.command == "run":
        result = run_pipeline(args.root)
        print(json.dumps(result,indent=2,sort_keys=True))
        if result["status"] == "PASS":
            ok, message = verify_run(args.root,result["run_id"])
            print(json.dumps({"verify":ok,"message":message}))
            return 0 if ok else 1
        return 2 if result["status"] == "ABSTAIN" else 1
    ok, message = verify_run(args.root,args.run_id)
    print(json.dumps({"run_id":args.run_id,"verify":ok,"message":message}))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
