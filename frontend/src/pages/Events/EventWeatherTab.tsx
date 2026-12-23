import { currentLocale } from '../../utils/locale';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { Event, EventWeather } from '../../api/events';

export function EventWeatherTab({ event, weather }: { event: Event; weather?: { forecasts?: EventWeather[] } }) {
  const { t } = useTranslation();
  if (!event.weatherSensitive) {
    return (
      <div className="text-center py-8 text-gray-500">
        <Icon name="cloud" className="w-12 h-12 mx-auto mb-4 opacity-50" />
        <p>Dit evenement is niet als weergevoelig gemarkeerd.</p>
        <p className="text-sm mt-2">Bewerk het evenement om weersvoorspellingen in te schakelen.</p>
      </div>
    );
  }

  if (!weather?.forecasts || weather.forecasts.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        <Icon name="cloud" className="w-12 h-12 mx-auto mb-4 opacity-50" />
        <p>{t('events.weather.noForecast')}</p>
        <p className="text-sm mt-2">{t('events.weather.coordinatesHint')}</p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="font-semibold mb-4">Weersvoorspelling</h3>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {weather.forecasts.map((forecast) => (
          <div key={forecast.id} className="border rounded-lg p-4">
            <div className="text-sm text-gray-500 mb-2">
              {new Date(forecast.forecastDate).toLocaleDateString(currentLocale(), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </div>
            <div className="flex items-center gap-4">
              <div className="text-3xl font-bold">{forecast.temperatureC}°</div>
              <div className="text-sm text-gray-600">{forecast.weatherDescription}</div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-gray-600">
              <div>Wind: {forecast.windSpeedKmh} km/u</div>
              <div>Neerslag: {forecast.precipitationProbability}%</div>
            </div>
            {forecast.alertMessage && (
              <div className="mt-3 p-2 bg-yellow-50 border border-yellow-200 rounded text-sm text-yellow-800">
                {forecast.alertMessage}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
