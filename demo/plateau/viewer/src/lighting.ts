import type { SkySpecification } from "maplibre-gl";

export type LightingName = "day" | "sunset";

export interface Lighting {
  sunColor: number;
  sunIntensity: number;
  /** Clockwise from north. */
  sunAzimuthDeg: number;
  /** Above the horizon. */
  sunElevationDeg: number;
  ambientColor: number;
  ambientIntensity: number;
  /** The colour and darkness (0 to 1) of a shadow on the map. */
  shadowColor: number;
  shadowOpacity: number;
  sky: SkySpecification;
}

/** Day is the newsletter's right-hand look, sunset its left-hand one. */
export const LIGHTINGS: Record<LightingName, Lighting> = {
  day: {
    sunColor: 0xfffaf2,
    sunIntensity: 3.4,
    sunAzimuthDeg: 140,
    sunElevationDeg: 52,
    ambientColor: 0xe8e4f4,
    ambientIntensity: 0.75,
    shadowColor: 0x2a2440,
    shadowOpacity: 0.42,
    sky: {
      "sky-color": "#cfe0ef",
      "horizon-color": "#f3efe7",
      "sky-horizon-blend": 0.6,
    },
  },
  sunset: {
    sunColor: 0xffd49a,
    sunIntensity: 2.8,
    sunAzimuthDeg: 250,
    sunElevationDeg: 12,
    ambientColor: 0xffb8a0,
    ambientIntensity: 1.25,
    shadowColor: 0x6a3828,
    shadowOpacity: 0.4,
    sky: {
      "sky-color": "#58507a",
      "horizon-color": "#f0a46a",
      "sky-horizon-blend": 0.7,
    },
  },
};

const DEG = Math.PI / 180;

/** The unit vector from the ground towards the sun, in metres east, north and up. */
export function sunDirection(
  l: Pick<Lighting, "sunAzimuthDeg" | "sunElevationDeg">,
): [number, number, number] {
  const az = l.sunAzimuthDeg * DEG;
  const el = l.sunElevationDeg * DEG;
  return [
    Math.sin(az) * Math.cos(el),
    Math.cos(az) * Math.cos(el),
    Math.sin(el),
  ];
}

/** The sun's orthographic shadow box around the map centre, in metres. */
export interface ShadowCamera {
  halfWidth: number;
  distance: number;
  near: number;
  far: number;
}

/** The tallest building whose shadow the box must hold, in metres. */
const TALLEST = 400;

/**
 * Narrower when closer, so a shadow map texel stays small on screen. A building whose shadow
 * lands in the box can stand up to `TALLEST / sin(elevation)` towards the sun from it, so the
 * light sits that much further out, plus the box corner; far reaches the opposite corner.
 */
export function shadowCamera(
  zoom: number,
  sunElevationDeg: number,
): ShadowCamera {
  const halfWidth = Math.min(6000, Math.max(150, 1200 * 2 ** (15 - zoom)));
  const corner = Math.SQRT2 * halfWidth;
  const distance =
    corner + TALLEST / Math.sin(Math.max(5, sunElevationDeg) * DEG) + 100;
  return { halfWidth, distance, near: 1, far: distance + corner + 100 };
}
