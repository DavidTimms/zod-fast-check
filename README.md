# zod-fast-check

A small library to automatically derive [fast-check](https://github.com/dubzzz/fast-check) [arbitraries](https://github.com/dubzzz/fast-check/blob/master/documentation/Arbitraries.md) from schemas defined using the validation library [Zod](https://github.com/colinhacks/zod). These enables easy and thorough property-based testing.

## Compatibility

zod-fast-check supports:

- Zod 4, including Zod Mini, and Zod 3 (from version 3.25.76)
- fast-check 3 (from version 3.10), 4 and 5

Schemas from Zod 3 and Zod 4 can be used with the same `ZodFastCheck` instance, which is useful if you are migrating between them.

Support for Zod 3 is planned to be removed in version 1.0.0.

## Usage

Here is a complete example using [Jest](https://jestjs.io/).

```ts
import * as z from "zod";
import * as fc from "fast-check";
import { ZodFastCheck } from "zod-fast-check";

// Define a Zod schema
const User = z.object({
  firstName: z.string(),
  lastName: z.string(),
});

// Define an operation using the data type
function fullName(user: unknown): string {
  const parsedUser = User.parse(user);
  return `${parsedUser.firstName} ${parsedUser.lastName}`;
}

// Create an arbitrary which generates valid inputs for the schema
const userArbitrary = ZodFastCheck().inputOf(User);

// Use the arbitrary in a property-based test
test("User's full name always contains their first and last names", () =>
  fc.assert(
    fc.property(userArbitrary, (user) => {
      const name = fullName(user);
      expect(name).toContain(user.firstName);
      expect(name).toContain(user.lastName);
    })
  ));
```

The main interface is the `ZodFastCheck` class, which has the following methods:

### inputOf

`inputOf<Schema>(zodSchema: Schema): Arbitrary<z.input<Schema>>`

Creates an arbitrary which will generate values which are valid inputs to the schema. This should be used for testing functions which use the schema for validation.

### outputOf

`outputOf<Schema>(zodSchema: Schema): Arbitrary<z.output<Schema>>`

Creates an arbitrary which will generate values which are valid outputs of parsing the schema. This means any transformations have already been applied to the values. This should be used for testing functions which do not use the schema directly, but use data parsed by the schema.

### override

`override<Schema>(schema: Schema, arbitrary: Arbitrary<z.input<Schema>>): ZodFastCheck`

Returns a new `ZodFastCheck` instance which will use the provided arbitrary when generating inputs for the given schema. This includes if the schema is used as a component of a larger schema.

For example, if we have a schema which validates that a string has a prefix, we can define an override to produce valid values.

```ts
const WithFoo = z.string().refine((s) => s.startsWith("foo"));

const zodFastCheck = ZodFastCheck().override(
  WithFoo,
  fc.string().map((s) => "foo" + s)
);

const arbitrary = zodFastCheck.inputOf(z.array(WithFoo));
```

Schema overrides are matched based on object identity, so you need to define the override using the exact schema object, rather than an equivalent schema. In Zod 4, this means that an override does not apply to schemas created from the original by calling methods like `refine`.

If you need to use zod-fast-check to generate the override, it is easy to end up with a circular dependency. You can avoid this by defining the override lazily using a function. This function is called with the `ZodFastCheck` instance as an argument.

```ts
const WithFoo = z.string().refine((s) => s.startsWith("foo"));

const zodFastCheck = ZodFastCheck().override(WithFoo, (zfc) =>
  zfc.inputOf(z.string()).map((s) => "foo" + s)
);

const arbitrary = zodFastCheck.inputOf(z.array(WithFoo));
```

## Supported Zod Schema Features

### Data types

✅ string (including regexes and formats like email, datetime, IP address, UUID and URL)  
✅ number  
✅ nan  
✅ bigint (including minimum, maximum and multipleOf)  
✅ boolean  
✅ date (including minimum and maximum)  
✅ undefined  
✅ null  
✅ symbol
✅ array  
✅ object  
✅ union  
✅ discriminated union  
✅ tuple  
✅ record  
✅ map  
✅ set  
✅ function  
✅ literal  
✅ enum  
✅ nativeEnum  
✅ promise  
✅ any  
✅ unknown  
✅ void  
✅ optional  
✅ nullable  
✅ default  
✅ branded types  
✅ transforms  
✅ refinements (see below)  
✅ pipe  
✅ catch  
✅ readonly  
✅ lazy (Zod 4 only, if not recursive)  
✅ template literal  
✅ codec  
✅ custom (by filtering, as with refinements)  
❌ recursive schemas  
❌ intersection  
❌ file  
❌ never

### Refinements

Refinements are supported, but they are produced by filtering the original arbitrary by the refinement function. This means that for refinements which have a very low probability of matching a random input, it will not be able to generate valid values. This is most common when using refinements to check that a string matches a particular format, or when combining a format like `email` with other checks, such as a short maximum length. If this occurs, it will throw a `ZodFastCheckGenerationError`.

In cases like this, it is recommended to define an override for the problematic subschema.

### Preprocessing

The input of `z.preprocess()` and `z.transform()` can be anything, so zod-fast-check can't tell what type of value your function expects. If it needs a particular type, such as a JSON string, define an override for the schema.

### Regexes

Strings which match a regex are generated directly, using fast-check's [`stringMatching`](https://fast-check.dev/docs/core-blocks/arbitraries/combiners/string/#stringmatching). It does not support some features, such as lookaheads, so an override is needed for regexes which use them. An override is also needed for `z.stringbool()` and `z.iban()`.
