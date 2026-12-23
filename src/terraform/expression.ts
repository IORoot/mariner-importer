/** Reads Terraform's expression language, as `hcl2json` leaves it: text with `${ }` in it. */

export type Expression =
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | { readonly kind: "template"; readonly parts: readonly Expression[]; readonly directives: boolean }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "get"; readonly of: Expression; readonly name: string }
  | { readonly kind: "index"; readonly of: Expression; readonly key: Expression }
  /** `of[*].rest`, where `rest` is applied to `{ kind: "each" }`. */
  | { readonly kind: "splat"; readonly of: Expression; readonly rest: Expression }
  | { readonly kind: "each" }
  | { readonly kind: "call"; readonly name: string; readonly args: readonly Expression[]; readonly spread: boolean }
  | { readonly kind: "if"; readonly test: Expression; readonly yes: Expression; readonly no: Expression }
  | { readonly kind: "binary"; readonly operator: string; readonly left: Expression; readonly right: Expression }
  | { readonly kind: "unary"; readonly operator: string; readonly of: Expression }
  | { readonly kind: "tuple"; readonly items: readonly Expression[] }
  | { readonly kind: "object"; readonly entries: readonly (readonly [Expression, Expression])[] }
  | {
      readonly kind: "for";
      readonly names: readonly string[];
      readonly over: Expression;
      /** Set for `{ for … : key => value }`. */
      readonly key?: Expression;
      readonly value: Expression;
      readonly when?: Expression;
      readonly grouped: boolean;
    };

const LEVELS = [["||"], ["&&"], ["==", "!="], ["<=", ">=", "<", ">"], ["+", "-"], ["*", "/", "%"]];
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t" };

class Reader {
  at = 0;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }

  fail(wanted: string): never {
    throw new SyntaxError(`Expected ${wanted} at "${this.text.slice(this.at, this.at + 30)}"`);
  }

  /** Skips space and comments; with `lines` false, stops at the end of the line. */
  space(lines = true): void {
    const pattern = lines ? /(?:\s|#.*|\/\/.*|\/\*[^]*?\*\/)*/y : /(?:[^\S\n]|#.*|\/\/.*|\/\*[^]*?\*\/)*/y;
    pattern.lastIndex = this.at;
    this.at += pattern.exec(this.text)![0].length;
  }

  match(pattern: RegExp): string | undefined {
    const sticky = new RegExp(pattern.source, `${pattern.flags}y`);
    sticky.lastIndex = this.at;
    const found = sticky.exec(this.text)?.[0];
    if (found !== undefined) this.at += found.length;
    return found;
  }

  take(text: string): boolean {
    this.space();
    if (!this.text.startsWith(text, this.at)) return false;
    this.at += text.length;
    return true;
  }

  need(text: string): void {
    if (!this.take(text)) this.fail(`"${text}"`);
  }

  /** Takes a whole word, such as `for`. */
  word(word: string): boolean {
    this.space();
    return this.match(new RegExp(`${word}(?![\\w-])`)) !== undefined;
  }

  name(): string {
    this.space();
    return this.match(/[\p{L}_][\p{L}\p{N}_-]*/u) ?? this.fail("a name");
  }

  expression(): Expression {
    const test = this.binary(0);
    if (!this.take("?")) return test;
    const yes = this.expression();
    this.need(":");
    return { kind: "if", test, yes, no: this.expression() };
  }

  binary(level: number): Expression {
    const operators = LEVELS[level];
    if (!operators) return this.unary();
    let left = this.binary(level + 1);
    for (;;) {
      const before = this.at;
      this.space();
      const operator = operators.find((one) => this.text.startsWith(one, this.at));
      // `=>` ends a key, it doesn't compare.
      if (!operator) {
        this.at = before;
        return left;
      }
      this.at += operator.length;
      left = { kind: "binary", operator, left, right: this.binary(level + 1) };
    }
  }

  unary(): Expression {
    this.space();
    const operator = this.match(/[!-]/);
    return operator ? { kind: "unary", operator, of: this.unary() } : this.postfix(this.primary());
  }

  postfix(start: Expression): Expression {
    let of = start;
    for (;;) {
      if (this.match(/\.\*|\[\s*\*\s*\]/)) {
        of = { kind: "splat", of, rest: this.postfix({ kind: "each" }) };
        continue;
      }
      // A line may start with a "." to carry on, but `...` ends an argument.
      const dot = this.match(/\s*\.(?!\.)\s*/);
      if (dot) {
        const number = this.match(/\d+/);
        of = number
          ? { kind: "index", of, key: { kind: "literal", value: Number(number) } }
          : { kind: "get", of, name: this.name() };
      } else if (this.match(/\[/)) {
        const key = this.expression();
        this.need("]");
        of = { kind: "index", of, key };
      } else return of;
    }
  }

  primary(): Expression {
    this.space();
    const number = this.match(/\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (number) return { kind: "literal", value: Number(number) };
    if (this.match(/"/)) return this.quoted();
    if (this.match(/<<-?/)) return this.heredoc();
    if (this.match(/\(/)) {
      const inside = this.expression();
      this.need(")");
      return inside;
    }
    if (this.match(/\[/)) return this.word("for") ? this.loop("]") : { kind: "tuple", items: this.list("]").items };
    if (this.match(/\{/)) return this.word("for") ? this.loop("}") : this.object();
    const name = this.name();
    if (name === "true" || name === "false") return { kind: "literal", value: name === "true" };
    if (name === "null") return { kind: "literal", value: null };
    if (this.match(/(?:::[\w-]+)*\(/)) {
      const { items, spread } = this.list(")");
      return { kind: "call", name, args: items, spread };
    }
    return { kind: "name", name };
  }

  list(close: string): { items: Expression[]; spread: boolean } {
    const items: Expression[] = [];
    let spread = false;
    while (!this.take(close)) {
      items.push(this.expression());
      spread = this.take("...") || spread;
      if (!this.take(",")) {
        this.need(close);
        break;
      }
    }
    return { items, spread };
  }

  object(): Expression {
    const entries: [Expression, Expression][] = [];
    while (!this.take("}")) {
      this.space();
      // A bare word is the key itself, unless it goes on to be an expression.
      const bare = this.match(/[\p{L}_][\p{L}\p{N}_-]*(?=\s*[=:])/u);
      const key: Expression = bare === undefined ? this.expression() : { kind: "literal", value: bare };
      if (!this.take("=")) this.need(":");
      entries.push([key, this.expression()]);
      this.take(",");
    }
    return { kind: "object", entries };
  }

  loop(close: string): Expression {
    const names = [this.name()];
    if (this.take(",")) names.push(this.name());
    if (!this.word("in")) this.fail('"in"');
    const over = this.expression();
    this.need(":");
    const first = this.expression();
    const value = this.take("=>") ? this.expression() : undefined;
    const grouped = this.take("...");
    const when = this.word("if") ? this.expression() : undefined;
    this.need(close);
    return {
      kind: "for",
      names,
      over,
      ...(value && { key: first }),
      value: value ?? first,
      ...(when && { when }),
      grouped,
    };
  }

  /** After the opening quote. */
  quoted(): Expression {
    return this.template(() => this.match(/"/) !== undefined, true);
  }

  heredoc(): Expression {
    const word = this.name();
    this.match(/.*\n/);
    const end = new RegExp(`^[^\\S\\n]*${word}[^\\S\\n]*$`, "m").exec(this.text.slice(this.at));
    if (!end) this.fail(word);
    const body = this.text.slice(this.at, this.at + end!.index);
    this.at += end!.index + end![0].length;
    return parseTemplate(body);
  }

  /** Text and `${ }`, until `ended`, which takes the closing mark. */
  template(ended: () => boolean, escapes: boolean): Expression {
    const parts: Expression[] = [];
    let text = "";
    let directives = false;
    const flush = () => {
      if (text) parts.push({ kind: "literal", value: text });
      text = "";
    };
    while (!ended()) {
      if (this.at >= this.text.length) this.fail("the end of a string");
      if (this.match(/\$\$\{/)) text += "${";
      else if (this.match(/%%\{/)) text += "%{";
      else if (this.match(/\$\{~?/)) {
        flush();
        parts.push(this.expression());
        this.space();
        this.match(/~/);
        this.need("}");
      } else if (this.match(/%\{~?/)) {
        // `%{ if … }` and `%{ for … }`: what it says can't be known, but what it mentions can.
        directives = true;
        this.space();
        const loop = this.match(/for\b[^]*?\bin\b/);
        if (loop || this.match(/if\b/)) parts.push(this.expression());
        this.match(/[^}]*\}/);
      } else if (escapes && this.match(/\\/)) {
        const code = this.match(/u[\da-fA-F]{4}/);
        const escaped = code ? String.fromCharCode(parseInt(code.slice(1), 16)) : this.text[this.at++]!;
        text += code ? escaped : (ESCAPES[escaped] ?? escaped);
      } else text += this.text[this.at++];
    }
    flush();
    const [only] = parts;
    if (!only) return { kind: "literal", value: "" };
    // `"${x}"` is x itself, whatever its type.
    return parts.length === 1 && !directives ? only : { kind: "template", parts, directives };
  }
}

/** The text of a string: `rg-${var.name}`. */
export const parseTemplate = (text: string): Expression => {
  if (!/[$%]\{/.test(text)) return { kind: "literal", value: text };
  const reader = new Reader(text);
  return reader.template(() => reader.at >= text.length, false);
};

/** An expression on its own: `var.name`. */
export const parseExpression = (text: string): Expression => {
  const reader = new Reader(text);
  const expression = reader.expression();
  reader.space();
  if (reader.at < text.length) reader.fail("the end");
  return expression;
};
