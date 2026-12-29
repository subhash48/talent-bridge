"""A Pydantic model's JSON schema in the strict form providers enforce, and the way back.

Schema-enforced output (OpenAI, Groq, Anthropic, Gemini, xAI) takes a subset of JSON Schema: every property
required, no extra properties, no references. strict() rewrites a Pydantic schema into it: references inlined,
optional properties made required-but-nullable, and keywords the providers don't all accept dropped (lengths,
patterns, defaults). Nothing is lost by that: the answer is still validated by the Pydantic model afterwards, which
is the only check that counts. prune() removes the nulls strict() invited, so a field's default applies again.

A schema that doesn't fit (a free-form map, a tuple, a recursive model) raises Unsupported, and the adapter asks
for a plain JSON object instead.
"""

import json
import re
from typing import Any

from pydantic import BaseModel

KEPT = ("type", "enum", "const", "description")
MAX_DEPTH = 12


class Unsupported(Exception):
    """The schema can't be put in the strict form."""


def _resolve(node: dict[str, Any], defs: dict[str, Any]) -> dict[str, Any]:
    while "$ref" in node:
        name = node["$ref"].rsplit("/", 1)[-1]
        if name not in defs:
            raise Unsupported(f"unknown reference {name}")
        node = {**defs[name], **{k: v for k, v in node.items() if k != "$ref"}}
    if "allOf" in node:
        if len(node["allOf"]) != 1:
            raise Unsupported("allOf")
        node = {**_resolve(node["allOf"][0], defs), **{k: v for k, v in node.items() if k != "allOf"}}
    return node


def _nullable(node: dict[str, Any]) -> bool:
    kind = node.get("type")
    if kind == "null" or (isinstance(kind, list) and "null" in kind):
        return True
    return any(_nullable(option) for option in node.get("anyOf", ()))


def _strict(node: dict[str, Any], defs: dict[str, Any], depth: int) -> dict[str, Any]:
    if depth > MAX_DEPTH:
        raise Unsupported("too deep, or recursive")
    node = _resolve(node, defs)
    if "prefixItems" in node or "patternProperties" in node:
        raise Unsupported("tuples and pattern properties")
    out: dict[str, Any] = {key: node[key] for key in KEPT if key in node}
    options = node.get("anyOf") or node.get("oneOf")
    if options:
        out["anyOf"] = [_strict(option, defs, depth + 1) for option in options]
    if "properties" in node or node.get("type") == "object":
        if node.get("additionalProperties") not in (None, False) or "properties" not in node:
            raise Unsupported("a free-form object")
        required = set(node.get("required", ()))
        properties = {}
        for name, child in node["properties"].items():
            strict_child = _strict(child, defs, depth + 1)
            if name not in required and not _nullable(strict_child):
                strict_child = {"anyOf": [strict_child, {"type": "null"}]}
            properties[name] = strict_child
        out |= {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}
    if "items" in node:
        out["items"] = _strict(node["items"], defs, depth + 1)
    return out


def strict(model: type[BaseModel]) -> dict[str, Any]:
    """The model's schema in the strict form. Raises Unsupported when it can't be."""
    raw = model.model_json_schema()
    out = _strict(raw, raw.get("$defs", {}), 0)
    if out.get("type") != "object":
        raise Unsupported("the root must be an object")
    return out


def _prune(value: Any, node: dict[str, Any], defs: dict[str, Any], depth: int) -> Any:
    if depth > MAX_DEPTH:
        return value
    try:
        node = _resolve(node, defs)
    except Unsupported:
        return value
    options = node.get("anyOf") or node.get("oneOf")
    if options:
        real = [option for option in options if _resolve(option, defs).get("type") != "null"]
        return _prune(value, real[0], defs, depth + 1) if len(real) == 1 else value
    if isinstance(value, dict) and isinstance(node.get("properties"), dict):
        required = set(node.get("required", ()))
        kept = {}
        for name, item in value.items():
            child = node["properties"].get(name)
            if child is None:
                kept[name] = item
            elif item is None and name not in required and not _nullable(_strict_safe(child, defs)):
                continue  # the null strict() invited: leave it out so the model's default applies
            else:
                kept[name] = _prune(item, child, defs, depth + 1)
        return kept
    if isinstance(value, list) and isinstance(node.get("items"), dict):
        return [_prune(item, node["items"], defs, depth + 1) for item in value]
    return value


def _strict_safe(node: dict[str, Any], defs: dict[str, Any]) -> dict[str, Any]:
    try:
        return _resolve(node, defs)
    except Unsupported:
        return node


def prune(value: Any, model: type[BaseModel]) -> Any:
    """The answer with the nulls for optional, non-nullable fields removed, ready for model_validate."""
    raw = model.model_json_schema()
    return _prune(value, raw, raw.get("$defs", {}), 0)


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")


def loads(text: str) -> Any:
    """A model's answer as JSON, with any Markdown code fence around it removed. Raises ValueError."""
    return json.loads(_FENCE.sub("", text.strip()))


def parse[Model: BaseModel](text: str, model: type[Model]) -> Model:
    """A model's answer validated against the schema it was asked for. Raises ValueError (pydantic's
    ValidationError is one) when it isn't JSON or doesn't have the shape."""
    return model.model_validate(prune(loads(text), model))


def minimal(model: type[BaseModel]) -> Any:
    """The smallest value that has the schema's shape, for the local fixture provider. Deterministic."""
    raw = model.model_json_schema()
    return _minimal(raw, raw.get("$defs", {}), 0)


def _minimal(node: dict[str, Any], defs: dict[str, Any], depth: int) -> Any:
    if depth > MAX_DEPTH:
        return None
    node = _resolve(node, defs)
    if "const" in node:
        return node["const"]
    if node.get("enum"):
        return node["enum"][0]
    if "default" in node and depth > 0:
        return node["default"]
    options = node.get("anyOf") or node.get("oneOf")
    if options:
        real = [option for option in options if _resolve(option, defs).get("type") != "null"]
        return _minimal(real[0], defs, depth + 1) if real else None
    kind = node.get("type")
    if kind == "object" or "properties" in node:
        required = node.get("required", ())
        return {
            name: _minimal(child, defs, depth + 1)
            for name, child in node.get("properties", {}).items()
            if name in required
        }
    if kind == "array":
        return [_minimal(node.get("items", {}), defs, depth + 1) for _ in range(int(node.get("minItems", 0)))]
    if kind == "string":
        text = "fixture".ljust(int(node.get("minLength", 0)), "x")
        return text[: int(node["maxLength"])] if "maxLength" in node else text
    if kind in ("integer", "number"):
        return node.get("minimum", node.get("exclusiveMinimum", -1) + 1 if "exclusiveMinimum" in node else 0)
    if kind == "boolean":
        return False
    return None
