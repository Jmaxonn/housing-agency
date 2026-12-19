export class AgencyError extends Error {
  constructor(code, message, field, cause) {
    super(message, { cause });
    this.code = code;
    this.field = field;
  }
}

export function invalid(field, message) {
  throw new AgencyError('INVALID_DATA', message, field);
}
