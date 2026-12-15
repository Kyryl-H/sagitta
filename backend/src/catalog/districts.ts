// Districts of Zhytomyr (data: Liza, #12). Used when the buyer doesn't share geolocation:
// they pick a district and distances are counted from its center.
export const DISTRICTS = [
  { code: 'stare-misto', name: 'Старе місто', lat: 50.248122, lng: 28.666914 },
  { code: 'zhytnii-rynok', name: 'Житній ринок', lat: 50.257534, lng: 28.671964 },
  { code: 'polova', name: 'Польова', lat: 50.246277, lng: 28.701268 },
  { code: 'putiatynka', name: 'Путятинка', lat: 50.24307, lng: 28.695997 },
  { code: 'smolianka', name: 'Смолянка', lat: 50.240322, lng: 28.692339 },
  { code: 'malovanka', name: 'Мальованка', lat: 50.253619, lng: 28.636952 },
  { code: 'korbutivka', name: 'Корбутівка', lat: 50.243395, lng: 28.625336 },
  { code: 'khmilnyky', name: 'Хмільники', lat: 50.271698, lng: 28.633289 },
  { code: 'bohunia', name: 'Богунія', lat: 50.27926, lng: 28.612799 },
  { code: 'kroshnia', name: 'Крошня', lat: 50.288909, lng: 28.660739 },
] as const;

export type DistrictCode = (typeof DISTRICTS)[number]['code'];

export const DISTRICT_CODES = DISTRICTS.map((d) => d.code) as [DistrictCode, ...DistrictCode[]];

export function findDistrict(code: string) {
  return DISTRICTS.find((d) => d.code === code) ?? null;
}
