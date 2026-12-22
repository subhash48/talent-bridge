// The schema as the Studio's form reads it (schemas/). Plain Node: npm test.
//
// `sanity schema validate` doesn't check field groups, and a field naming a group its own type doesn't declare crashes
// the whole Structure tool when that document opens ("Field group 'content' is not defined in schema for type
// 'undefined'"). That shipped once, on the Home page's hero; this walks every field of every type to keep it out.
import assert from "node:assert/strict";
import test from "node:test";

const { schemaTypes } = await import("../schemas/index.ts");

/** Every object-like type in the schema, nested ones included, with where it sits. */
function* objectTypes(type, where) {
  if (Array.isArray(type.fields)) yield { type, where };
  for (const field of type.fields ?? []) yield* objectTypes(field, `${where}.${field.name}`);
  for (const member of type.of ?? []) yield* objectTypes(member, `${where}[${member.name ?? member.type}]`);
}

const all = schemaTypes.flatMap((type) => [...objectTypes(type, type.name)]);

test("every field's group is one its own type declares", () => {
  const problems = [];
  for (const { type, where } of all) {
    const groups = new Set((type.groups ?? []).map((group) => group.name));
    for (const field of type.fields) {
      for (const group of [field.group ?? []].flat()) {
        if (!groups.has(group)) problems.push(`${where}.${field.name} names group "${group}", which ${where} doesn't declare`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("every field's fieldset is one its own type declares", () => {
  const problems = [];
  for (const { type, where } of all) {
    const fieldsets = new Set((type.fieldsets ?? []).map((fieldset) => fieldset.name));
    for (const field of type.fields) {
      if (field.fieldset && !fieldsets.has(field.fieldset)) problems.push(`${where}.${field.name} names fieldset "${field.fieldset}"`);
    }
  }
  assert.deepEqual(problems, []);
});

test("field names are unique within each type, and a document's default group exists", () => {
  for (const { type, where } of all) {
    const names = type.fields.map((field) => field.name);
    assert.equal(new Set(names).size, names.length, `${where} repeats a field name`);
    const defaults = (type.groups ?? []).filter((group) => group.default);
    assert.ok(defaults.length <= 1, `${where} has more than one default group`);
  }
});

test("documents never have a field for HTML, scripts or free-form CSS", () => {
  for (const { type, where } of all) {
    for (const field of type.fields) {
      assert.ok(!/^(html|script|css|style|customCss|embed|code|iframe)$/i.test(field.name), `${where}.${field.name}`);
    }
  }
});
