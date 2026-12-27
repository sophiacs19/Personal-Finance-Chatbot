import { useEffect, useState } from 'react';

// Chart colors (validated categorical slots 1–2 plus chrome) for light and dark.
// SVG attributes need concrete colors, so charts read these instead of CSS vars.
const LIGHT = {
  surface: '#ffffff',
  text: '#191919',
  textSecondary: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  hover: 'rgba(11, 11, 11, 0.04)',
  series1: '#257de0',
  series2: '#f47230',
  muted: '#a3a3a3',
};

const DARK = {
  surface: '#191919',
  text: '#efefef',
  textSecondary: '#9c9c9c',
  grid: '#303030',
  axis: '#474747',
  hover: 'rgba(255, 255, 255, 0.05)',
  series1: '#338ced',
  series2: '#e76624',
  muted: '#5f5f5f',
};

const query = '(prefers-color-scheme: dark)';

export function useChartTheme() {
  const [dark, setDark] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const onChange = (event) => setDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return dark ? DARK : LIGHT;
}
