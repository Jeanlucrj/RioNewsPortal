import { useQuery } from "@tanstack/react-query";
import { Cloud, CloudRain, Sun, CloudLightning, Snowflake, Wind } from "lucide-react";
import { useLanguage, type SupportedLang } from "@/lib/i18n";

interface WeatherData {
  current: {
    temperature_2m: number;
    weathercode: number;
  };
}

function getWeatherIcon(code: number) {
  if (code === 0) return <Sun className="h-4 w-4 text-yellow-400" />;
  if (code <= 3) return <Cloud className="h-4 w-4 text-gray-400" />;
  if (code <= 67) return <CloudRain className="h-4 w-4 text-blue-400" />;
  if (code <= 77) return <Snowflake className="h-4 w-4 text-blue-200" />;
  if (code <= 82) return <CloudRain className="h-4 w-4 text-blue-500" />;
  if (code <= 99) return <CloudLightning className="h-4 w-4 text-yellow-500" />;
  return <Wind className="h-4 w-4 text-gray-400" />;
}

function getWeatherLabel(code: number, lang: SupportedLang): string {
  const labels: Record<SupportedLang, string[]> = {
    pt: ["Ensolarado", "Poucas nuvens", "Nublado", "Neblina", "Chuva", "Neve", "Pancadas", "Trovoada", "Variável"],
    en: ["Sunny", "Partly cloudy", "Cloudy", "Fog", "Rain", "Snow", "Showers", "Thunderstorm", "Variable"],
    es: ["Soleado", "Pocas nubes", "Nublado", "Niebla", "Lluvia", "Nieve", "Chubascos", "Tormenta", "Variable"],
    it: ["Soleggiato", "Poco nuvoloso", "Nuvoloso", "Nebbia", "Pioggia", "Neve", "Rovesci", "Temporale", "Variabile"],
    fr: ["Ensoleillé", "Peu nuageux", "Nuageux", "Brouillard", "Pluie", "Neige", "Averses", "Orage", "Variable"],
    ru: ["Ясно", "Малооблачно", "Облачно", "Туман", "Дождь", "Снег", "Ливень", "Гроза", "Переменно"],
    zh: ["晴", "多云", "阴", "雾", "雨", "雪", "阵雨", "雷暴", "多变"],
    hi: ["धूप", "आंशिक बादल", "बादल", "कोहरा", "बारिश", "बर्फ़", "बौछार", "आंधी", "परिवर्तनीय"],
  };
  const l = labels[lang];
  if (code === 0) return l[0];
  if (code <= 2) return l[1];
  if (code <= 3) return l[2];
  if (code <= 49) return l[3];
  if (code <= 67) return l[4];
  if (code <= 77) return l[5];
  if (code <= 82) return l[6];
  if (code <= 99) return l[7];
  return l[8];
}

export function WeatherWidget() {
  const { lang } = useLanguage();
  const { data } = useQuery<WeatherData>({
    queryKey: ["weather-rio"],
    queryFn: () =>
      fetch(
        "https://api.open-meteo.com/v1/forecast?latitude=-22.9068&longitude=-43.1729&current=temperature_2m,weathercode&timezone=America%2FSao_Paulo"
      ).then((r) => r.json()),
    staleTime: 10 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
  });

  if (!data?.current) return null;

  const { temperature_2m, weathercode } = data.current;
  const temp = Math.round(temperature_2m);

  return (
    <div
      className="hidden sm:flex items-center gap-1.5 text-sm text-muted-foreground px-2"
      title={`Rio de Janeiro — ${getWeatherLabel(weathercode, lang)}`}
    >
      {getWeatherIcon(weathercode)}
      <span className="font-medium tabular-nums">{temp}°C</span>
      <span className="hidden lg:inline text-xs">{lang === "es" ? "Río" : "Rio"}</span>
    </div>
  );
}
