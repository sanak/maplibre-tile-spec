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
  /** How dark a shadow on the map is, from 0 to 1. */
  shadowOpacity: number;
  sky: SkySpecification;
}

/** Day is the newsletter's right-hand look, sunset its left-hand one. */
export const LIGHTINGS: Record<LightingName, Lighting> = {
  day: {
    sunColor: 0xffffff,
    sunIntensity: 2.2,
    sunAzimuthDeg: 140,
    sunElevationDeg: 52,
    ambientColor: 0xffffff,
    ambientIntensity: 1.0,
    shadowOpacity: 0.22,
    sky: {
      "sky-color": "#cfe0ef",
      "horizon-color": "#f3efe7",
      "sky-horizon-blend": 0.6,
    },
  },
  sunset: {
    sunColor: 0xffa566,
    sunIntensity: 2.6,
    sunAzimuthDeg: 250,
    sunElevationDeg: 12,
    ambientColor: 0xffd9bf,
    ambientIntensity: 0.75,
    shadowOpacity: 0.38,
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

/**
 * Narrower when closer, so a shadow map texel stays small on screen. The light sits
 * `distance` from the centre, far enough that a box corner and a 400 m tower on it stay
 * between near and far whatever the sun's elevation.
 */
export function shadowCamera(zoom: number): ShadowCamera {
  const halfWidth = Math.min(6000, Math.max(150, 1200 * 2 ** (15 - zoom)));
  const distance = 1.5 * halfWidth + 500;
  return { halfWidth, distance, near: 1, far: 2 * distance };
}
