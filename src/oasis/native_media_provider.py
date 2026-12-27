"""Native local image provider for OASIS's existing durable generation manager."""
from __future__ import annotations
from collections.abc import Mapping
from .generation import GeneratedAsset
from .native_media import encode_png, render_rgb

class NativeImageProvider:
    """No-network procedural provider; GenerationManager owns atomic write and OASIS import."""
    provider_id = "heavenzfire-native-procedural"
    provider_version = "0.1.0"
    network_policy = "none"
    data_retention = "none"

    def generate(self, prompt: str, config: Mapping[str, object]) -> GeneratedAsset:
        seed = config.get("seed", 0)
        width = config.get("width", 128)
        height = config.get("height", 128)
        if type(seed) is not int or type(width) is not int or type(height) is not int:
            raise ValueError("seed, width, and height must be integers")
        rgb = render_rgb(prompt, seed, width, height)
        return GeneratedAsset(encode_png(rgb, width, height), "image/png")
