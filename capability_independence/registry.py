"""Fail-closed registry for explicitly granted tool capabilities."""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import FrozenSet, Iterable


class Capability(str, Enum):
    REPO_READ = "repo_read"
    LOCAL_FILE_READ = "local_file_read"
    TEXT_EXTRACT = "text_extract"
    MODEL_INFERENCE = "model_inference"
    BROWSER_READ = "browser_read"
    BROWSER_WRITE = "browser_write"
    NETWORK_READ = "network_read"


@dataclass(frozen=True)
class ToolSpec:
    name: str
    capabilities: FrozenSet[Capability]
    description: str
    reversible: bool = True

    def __post_init__(self) -> None:
        if not self.name.strip() or not self.description.strip():
            raise ValueError("tool name and description are required")


class ToolRegistry:
    """A tool is usable only when registered and every required grant is present."""

    def __init__(self, tools: Iterable[ToolSpec] = ()) -> None:
        self._tools: dict[str, ToolSpec] = {}
        for tool in tools:
            self.register(tool)

    def register(self, tool: ToolSpec) -> None:
        if tool.name in self._tools:
            raise ValueError(f"tool_already_registered:{tool.name}")
        self._tools[tool.name] = tool

    def authorize(self, tool_name: str, grants: FrozenSet[Capability]) -> bool:
        tool = self._tools.get(tool_name)
        return bool(tool and tool.capabilities.issubset(grants))

    def describe(self) -> list[dict[str, object]]:
        return [
            {"name": tool.name, "description": tool.description,
             "capabilities": sorted(cap.value for cap in tool.capabilities),
             "reversible": tool.reversible}
            for tool in sorted(self._tools.values(), key=lambda item: item.name)
        ]
