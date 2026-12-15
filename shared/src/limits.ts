/** Input limits. The server enforces them; the client uses them for early feedback. */
export const LIMITS = {
  /** Max display-name length in characters (Unicode code points), after clean-up. */
  nameMaxLength: 32,
  /** Max message length in characters (Unicode code points), after clean-up. */
  messageMaxLength: 2000,
} as const;
