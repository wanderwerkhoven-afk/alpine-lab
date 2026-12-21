import test from 'node:test';
import assert from 'node:assert/strict';
import {AREAS,activeWeatherHours,cacheKey,forecastForLevel,identifyArea,weatherUrl,weatherLabel} from '../src/weather/weather.ts';
const area=AREAS[0], start=Date.parse('2026-12-19T10:00:00+01:00'), end=start+3*3600000;
test('forecast uses representative valley and mountain elevations',()=>{
 const url=new URL(weatherUrl({area}));assert.equal(url.searchParams.get('elevation'),'950,2000');assert.equal(url.searchParams.get('forecast_days'),'5');
});
test('historical requests and cache are keyed by Austrian local dates',()=>{
 const s=Date.parse('2026-12-19T00:30:00+01:00'), e=s+3600000;
 const r={area,start:s,end:e};const url=new URL(weatherUrl(r,Date.parse('2027-01-01')));
 assert.equal(url.hostname,'historical-forecast-api.open-meteo.com');assert.equal(url.searchParams.get('start_date'),'2026-12-18');assert.match(cacheKey(r),/2026-12-19:2026-12-19$/);
});
test('session hours omit fully paused hours and preserve negative temperatures',()=>{
 const hourly={time:[start/1000,start/1000+3600,start/1000+7200],temperature_2m:[-4,-2,0],wind_gusts_10m:[12,20,15]};
 const rows=activeWeatherHours({hourly},start,end,[{start:3600000,end:7200000}]);
 assert.deepEqual(rows.map(x=>x.temperature),[-4,0]);assert.deepEqual(rows.map(x=>x.gust),[12,15]);
});
test('unknown route does not silently select a resort',()=>{
 assert.equal(identifyArea([]),undefined);assert.equal(identifyArea([{lat:52,lon:5}]),undefined);assert.equal(identifyArea([{lat:47.33,lon:13.33}])?.id,area.id);
});
test('weather labels distinguish snow from rain',()=>{assert.equal(weatherLabel(75).label,'Sneeuw');assert.equal(weatherLabel(63).label,'Neerslag');assert.equal(weatherLabel(null).label,'Onbekend')});

test('selected weather level uses its own hourly and daily forecast and label',()=>{
 const valley={current:{temperature_2m:5},hourly:{time:[start/1000],temperature_2m:[6]},daily:{time:[start/1000],temperature_2m_max:[8]}};
 const mountain={current:{temperature_2m:-5},hourly:{time:[start/1000],temperature_2m:[-4]},daily:{time:[start/1000],temperature_2m_max:[-2]}};
 const data={valley,mountain};
 const low=forecastForLevel(data,'valley'),high=forecastForLevel(data,'mountain');
 assert.equal(low.label,'dal');assert.equal(low.model,valley);
 assert.equal(high.label,'berg');assert.equal(high.model,mountain);
});
