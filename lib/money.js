function decimalParts(value) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) return null;
  return { whole: match[1], fraction: match[2] || "" };
}

function calculateOrderTotal(items) {
  const parts = items.map(item => decimalParts(item.product.price));
  if (parts.some(value => !value)) return null;
  const scale = Math.max(0, ...parts.map(value => value.fraction.length));
  const multiplier = 10n ** BigInt(scale);
  let total = 0n;

  parts.forEach((part, index) => {
    const units = BigInt(part.whole + part.fraction.padEnd(scale, "0"));
    total += units * BigInt(items[index].quantity);
  });

  const whole = total / multiplier;
  const fractional = scale ? (total % multiplier).toString().padStart(scale, "0").replace(/0+$/, "") : "";
  return fractional ? `${whole}.${fractional}` : whole.toString();
}

module.exports = { calculateOrderTotal };
