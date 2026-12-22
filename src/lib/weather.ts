import { useEffect, useState } from 'react';

/**
 * Tempo agora na cidade da barbearia (Linhares - ES), para o canto da TV.
 * Dados do Instituto de Meteorologia da Noruega (api.met.no), grátis e sem chave.
 */
export const WEATHER_PLACE = { name: 'Linhares', lat: -19.39, lon: -40.07 };

export type WeatherKind = 'sun' | 'moon' | 'partly' | 'cloud' | 'rain' | 'storm' | 'fog';
export interface Weather {
  temp: number;
  text: string;
  kind?: WeatherKind;
  /** Máxima e mínima das próximas horas. */
  max?: number | null;
  min?: number | null;
}

/** Tipo de ícone a partir do código do tempo (met.no). */
export function symbolKind(code: string): WeatherKind {
  const night = code.endsWith('_night');
  const c = code.replace(/_(day|night|polartwilight)$/, '');
  if (c.includes('thunder')) return 'storm';
  if (c.includes('rain') || c.includes('sleet') || c.includes('snow')) return 'rain';
  if (c === 'fog') return 'fog';
  if (c === 'cloudy') return 'cloud';
  if (c === 'partlycloudy' || c === 'fair') return night ? 'moon' : 'partly';
  return night ? 'moon' : 'sun';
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
  const six = now?.next_6_hours?.details ?? {};
  const max = typeof six.air_temperature_max === 'number' ? Math.round(Math.max(six.air_temperature_max, temp)) : null;
  const min = typeof six.air_temperature_min === 'number' ? Math.round(Math.min(six.air_temperature_min, temp)) : null;
  return { temp: Math.round(temp), text: describeSymbol(code), kind: symbolKind(code), max, min };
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
