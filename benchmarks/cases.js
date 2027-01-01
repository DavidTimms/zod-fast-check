// The schemas to benchmark. Each function is called with "z" from either Zod 3
// or Zod 4. Cases which a version of Zod does not support are skipped.

const nest = (depth, schema, wrap) => {
  for (let i = 0; i < depth; i++) schema = wrap(schema);
  return schema;
};

const user = (z) =>
  z.object({
    id: z.string().uuid(),
    name: z.string().min(1).max(50),
    email: z.string().email(),
    age: z.number().int().min(0).max(120),
    active: z.boolean(),
    role: z.enum(["admin", "editor", "viewer"]),
  });

const point = (z) => z.object({ label: z.string(), value: z.number() });

module.exports = {
  "flat object": user,
  "wide object": (z) => {
    const types = [z.string(), z.number(), z.boolean(), z.string().optional()];
    const shape = {};
    for (let i = 0; i < 100; i++) shape["key" + i] = types[i % types.length];
    return z.object(shape);
  },
  "deep object": (z) =>
    nest(20, user(z), (child) =>
      z.object({ a: z.string(), b: z.number(), child })
    ),
  "deep refinements": (z) =>
    nest(12, user(z), (child) =>
      z.object({ a: z.string(), child }).refine(() => true)
    ),
  "nested arrays": (z) =>
    nest(3, point(z), (item) => z.object({ items: z.array(item) })),
  "nested arrays, min 1": (z) =>
    nest(3, point(z), (item) => z.object({ items: z.array(item).min(1) })),
  "array, max 100": (z) => z.array(user(z)).max(100),
  "discriminated union": (z) => {
    const options = [];
    for (let i = 0; i < 10; i++) {
      options.push(z.object({ type: z.literal("t" + i), value: z.string() }));
    }
    return z.array(z.discriminatedUnion("type", options));
  },
  "output of transform": (z) =>
    z.array(z.object({ a: z.string().transform((s) => s.length) })),
  "string: regex": (z) => z.string().regex(/^[A-Z]{2}\d{4}$/),
  "string: uuid": (z) => z.string().uuid(),
  "string: email": (z) => z.string().email(),
  "string: url": (z) => z.string().url(),
  "string: datetime": (z) => z.string().datetime(),
  "string: nanoid": (z) => z.string().nanoid(),
  "string: ulid": (z) => z.string().ulid(),
  "string: ipv6": (z) => (z.ipv6 ? z.ipv6() : z.string().ip({ version: "v6" })),
  "string: jwt": (z) => z.string().jwt(),
};
