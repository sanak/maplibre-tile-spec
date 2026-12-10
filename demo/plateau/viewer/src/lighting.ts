export type LightingName = "day" | "sunset";

/** The sun at `[radial, azimuth, polar]`, as a MapLibre map-anchored light takes it. */
export type LightPosition = [number, number, number];

export interface Lighting {
  /** Clockwise from north. */
  sunAzimuthDeg: number;
  /** Above the horizon. */
  sunElevationDeg: number;
  /** The style's `light`, with the preview build's ambient and shadow properties. */
  light: Record<string, unknown>;
  /** The style's `sky`, with the preview build's flat-map fog. */
  sky: Record<string, unknown>;
  wallColor: string;
  roofColor: string;
}

/** How far out MapLibre places the light; it only shades, so any distance does. */
const RADIAL = 1.15;

/** MapLibre measures the polar angle down from straight above, not up from the horizon. */
export function lightPosition(
  sunAzimuthDeg: number,
  sunElevationDeg: number,
): LightPosition {
  return [RADIAL, sunAzimuthDeg, 90 - sunElevationDeg];
}

function lighting(
  sunAzimuthDeg: number,
  sunElevationDeg: number,
  rest: Omit<Lighting, "sunAzimuthDeg" | "sunElevationDeg">,
): Lighting {
  return {
    sunAzimuthDeg,
    sunElevationDeg,
    ...rest,
    light: {
      anchor: "map",
      position: lightPosition(sunAzimuthDeg, sunElevationDeg),
      ...rest.light,
    },
  };
}

/**
 * Day is the newsletter's right-hand look, sunset its left-hand one. Colours and intensities follow
 * the Immersive 3D Maps preview's day and golden-hour presets.
 */
export const LIGHTINGS: Record<LightingName, Lighting> = {
  day: lighting(140, 52, {
    light: {
      color: "#fff1dc",
      intensity: 0.62,
      "ambient-color": "#d9e1ff",
      "ambient-intensity": 0.66,
      "shadow-intensity": 1,
    },
    sky: {
      "sky-color": "#4f86c6",
      "horizon-color": "#e9e2d0",
      "fog-color": "#dce4f0",
      "sky-horizon-blend": 0.2,
      "horizon-fog-blend": 0.25,
      "fog-ground-blend": 0,
      "atmosphere-blend": 0,
    },
    wallColor: "#fbf7f0",
    roofColor: "#ece6dc",
  }),
  sunset: lighting(250, 12, {
    light: {
      color: "#ffb574",
      intensity: 0.8,
      "ambient-color": "#9aa6ff",
      "ambient-intensity": 0.75,
      "shadow-intensity": 1,
    },
    sky: {
      "sky-color": "#243d63",
      "horizon-color": "#ff9f5a",
      "fog-color": "#f2a878",
      "sky-horizon-blend": 0.2,
      "horizon-fog-blend": 0.25,
      "fog-ground-blend": 0,
      "atmosphere-blend": 0,
    },
    wallColor: "#fff3e2",
    roofColor: "#e3c3a8",
  }),
};
