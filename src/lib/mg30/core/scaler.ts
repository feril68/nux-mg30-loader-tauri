import { KNOB_SCALE } from "../constants/scales";

export const scaleToMidi = (parameterName: string, inputValue: number): number => {
  const rangeStr = (KNOB_SCALE as Record<string, string>)[parameterName] || "0-100";

  const match = rangeStr.match(/^(-?\d+\.?\d*)-(-?\d+\.?\d*)$/);

  let min = 0.0;
  let max = 100.0;

  if (match) {
    min = parseFloat(match[1]);
    max = parseFloat(match[2]);
  }

  const clampedValue = Math.min(max, Math.max(min, inputValue));

  if (parameterName.includes("Cut")) {
    const effectiveMin = min === 0 ? 1 : min;
    const logMin = Math.log10(effectiveMin);
    const logMax = Math.log10(max);
    const logInput = Math.log10(Math.max(clampedValue, effectiveMin));

    return Math.trunc(((logInput - logMin) / (logMax - logMin)) * 100);
  }

  const percentage = (clampedValue - min) / (max - min);

  return Math.trunc(percentage * 100);
};

/**
 * The inverse of {@link scaleToMidi}: turns a knob value reported by the pedal
 * (always 0-100) back into the parameter's own units. Log-scaled cut parameters
 * are approximate by nature, since several values share one knob position.
 */
export const scaleFromMidi = (parameterName: string, midiValue: number): number => {
  const rangeStr = (KNOB_SCALE as Record<string, string>)[parameterName] || "0-100";
  const match = rangeStr.match(/^(-?\d+\.?\d*)-(-?\d+\.?\d*)$/);

  let min = 0.0;
  let max = 100.0;

  if (match) {
    min = parseFloat(match[1]);
    max = parseFloat(match[2]);
  }

  const percentage = Math.min(100, Math.max(0, midiValue)) / 100;

  if (parameterName.includes("Cut")) {
    const effectiveMin = min === 0 ? 1 : min;
    const value = effectiveMin * Math.pow(max / effectiveMin, percentage);
    return Math.round(value * 100) / 100;
  }

  const value = min + percentage * (max - min);
  return Math.round(value * 100) / 100;
};
