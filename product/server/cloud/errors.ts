export class Problem extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function requireThat(
  x: unknown,
  status = 403,
  msg = "Permission denied.",
): asserts x {
  if (!x) throw new Problem(status, msg);
}
