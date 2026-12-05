/** First letter in upper case (Danish rules), the rest as it is. Doesn't trim: callers decide what to cut. */
export const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase('da') + s.slice(1)
