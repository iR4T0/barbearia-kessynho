import { useEffect, useState } from 'react';

/**
 * Tempo agora na cidade da barbearia (Linhares - ES), para o canto da TV.
 * Dados do Instituto de Meteorologia da Noruega (api.met.no), grátis e sem chave.
 */
export const WEATHER_PLACE = { name: 'Linhares', lat: -19.39, lon: -40.07 };

export interface Weather {
  temp: number;
  text: string;
}

export function describeSymbol(code: string): string {
  const c = code.replace(/_(day|night|polartwilight)$/, '');
  if (c.includes('thunder')) return 'Trovoadas';
  if (c.includes('sleet') || c.includes('snow')) return 'Chuva fria';
  if (c.includes('showers')) return 'Pancadas de chuva';
  if (c.includes('lightrain')) return 'Garoa';
  if (c.includes('rain')) return 'Chuva';
  if (c === 'fog') return 'Neblina';
  if (c === 'cloudy') return 'Nublado';
  if (c === 'partlycloudy') return 'Parcialmente nublado';
  if (c === 'fair') return 'Poucas nuvens';
  if (c === 'clearsky') return 'Céu limpo';
  return '';
}

export async function fetchWeather(lat = WEATHER_PLACE.lat, lon = WEATHER_PLACE.lon): Promise<Weather | null> {
  const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`);
  if (!r.ok) return null;
  const j = await r.json();
  const now = j?.properties?.timeseries?.[0]?.data;
  const temp = now?.instant?.details?.air_temperature;
  if (typeof temp !== 'number') return null;
  const code: string = now?.next_1_hours?.summary?.symbol_code ?? now?.next_6_hours?.summary?.symbol_code ?? '';
  return { temp: Math.round(temp), text: describeSymbol(code) };
}

/** Atualiza a cada 30 min; sem internet ou erro, some sem atrapalhar. */
export function useWeather(enabled = true): Weather | null {
  const [w, setW] = useState<Weather | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      fetchWeather()
        .then((x) => alive && x && setW(x))
        .catch(() => undefined);
    void load();
    const id = window.setInterval(load, 30 * 60000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [enabled]);
  return w;
}
