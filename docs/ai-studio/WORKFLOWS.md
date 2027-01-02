# Workflow custody

Store portable ComfyUI workflow JSON under `workflows/comfyui/`.

Rules:

- Workflow JSON must not embed credentials, API keys, signed URLs, or private filesystem paths.
- Prefer relative model identifiers that resolve through the local model inventory.
- Record required custom nodes and pinned revisions in a companion README.
- Treat imported workflows and custom nodes as untrusted code until reviewed. A workflow can trigger custom Python code through custom nodes.
- Keep input images and generated outputs out of Git unless explicitly selected for publication.
- Validate JSON syntax and scan for credential-like strings before committing.
- Preserve a known-good minimal workflow separately from experimental graphs.
