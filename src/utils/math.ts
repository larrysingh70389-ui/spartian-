const MAX_INPUT_LENGTH = 160;
const MAX_ABS_VALUE = 1e12;

export function evaluateMathExpression(input: string): number {
  const source = input.replace(/\s+/g, "");
  if (!source || source.length > MAX_INPUT_LENGTH) throw new Error("Enter a valid expression (maximum 160 characters).");

  let position = 0;
  const peek = () => source[position] ?? "";
  const consume = (char: string) => {
    if (peek() !== char) return false;
    position += 1;
    return true;
  };
  const checked = (value: number): number => {
    if (!Number.isFinite(value) || Math.abs(value) > MAX_ABS_VALUE) throw new Error("That result is outside the supported range.");
    return value;
  };

  function primary(): number {
    if (consume("(")) {
      const value = expression();
      if (!consume(")")) throw new Error("Missing closing parenthesis.");
      return value;
    }
    const start = position;
    while (/\d/.test(peek())) position += 1;
    if (consume(".")) while (/\d/.test(peek())) position += 1;
    if (start === position) throw new Error("Expected a number.");
    const value = Number(source.slice(start, position));
    if (!Number.isFinite(value)) throw new Error("Invalid number.");
    return value;
  }

  function power(): number {
    const base = primary();
    if (consume("^")) return checked(base ** unary());
    return base;
  }

  function unary(): number {
    if (consume("+")) return unary();
    if (consume("-")) return -unary();
    return power();
  }

  function term(): number {
    let value = unary();
    while (true) {
      if (consume("*")) value = checked(value * unary());
      else if (consume("/")) {
        const divisor = unary();
        if (divisor === 0) throw new Error("Cannot divide by zero.");
        value = checked(value / divisor);
      } else if (consume("%")) {
        const divisor = unary();
        if (divisor === 0) throw new Error("Cannot divide by zero.");
        value = checked(value % divisor);
      } else return value;
    }
  }

  function expression(): number {
    let value = term();
    while (true) {
      if (consume("+")) value = checked(value + term());
      else if (consume("-")) value = checked(value - term());
      else return value;
    }
  }

  const result = expression();
  if (position !== source.length) throw new Error("Unsupported character or malformed expression.");
  return checked(result);
}
