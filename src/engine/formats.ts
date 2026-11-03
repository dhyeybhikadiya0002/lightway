/**
 * Line rates. A faster signal needs more spectrum and reaches less far.
 * Values are illustrative, in the range of modern coherent optics. They are not any vendor's specs.
 */

/** The C band, split into 12.5 GHz flexgrid slots (ITU-T G.694.1). */
export const SLOT_GHZ = 12.5;
export const SLOTS = 384; // 4.8 THz

export type Rate = "100G" | "400G" | "800G";

export interface Format {
  rate: Rate;
  gbps: number;
  ghz: number;
  slots: number;
  reachKm: number;
}

export const FORMATS: Record<Rate, Format> = {
  "100G": { rate: "100G", gbps: 100, ghz: 50, slots: 4, reachKm: 4500 },
  "400G": { rate: "400G", gbps: 400, ghz: 75, slots: 6, reachKm: 1500 },
  "800G": { rate: "800G", gbps: 800, ghz: 112.5, slots: 9, reachKm: 700 },
};

export const RATES: Rate[] = ["100G", "400G", "800G"];
