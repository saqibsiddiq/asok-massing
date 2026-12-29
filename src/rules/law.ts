// What each rule says: once in plain words, and once in the law's own Thai, shortened to the part we use.
// The Thai is taken from the same texts as the numbers in limits.ts. Rules read from several clauses have none.
import { legalRoadSetback } from '../geom/heightPlane.ts';
import * as L from './limits.ts';
import type { Check, Proposal, RuleId, Site } from './types.ts';

export interface Law { plain: string; thai: string | null }
type Say = (site: Site, plan: Proposal, check: Check) => Law;

const m = (v: number) => `${Number(v.toFixed(1))} m`;
const homes = (site: Site) => site.use === 'condo' || site.use === 'mixed' || site.use === 'hotel';

const ROAD_THAI = (w: number) => (w < 10
  ? 'ถ้าถนนสาธารณะนั้นมีความกว้างน้อยกว่า ๑๐ เมตร ให้ร่นแนวอาคารห่างจากกึ่งกลางถนนสาธารณะอย่างน้อย ๖ เมตร'
  : w <= 20
    ? 'ถ้าถนนสาธารณะนั้นมีความกว้างตั้งแต่ ๑๐ เมตรขึ้นไปแต่ไม่เกิน ๒๐ เมตร ให้ร่นแนวอาคารห่างจากเขตถนนสาธารณะอย่างน้อย ๑ ใน ๑๐ ของความกว้างของถนนสาธารณะ'
    : 'ถ้าถนนสาธารณะนั้นมีความกว้างเกิน ๒๐ เมตรขึ้นไป ให้ร่นแนวอาคารห่างจากเขตถนนสาธารณะอย่างน้อย ๒ เมตร');

const LAWS: Record<RuleId, Say> = {
  ZONE: (site) => ({ plain: `The city plan puts this land in zone ${L.zoneLimits(site).name}, which sets how much may be built on it.`, thai: null }),
  FAR: (site) => {
    const { farMax } = L.zoneLimits(site);
    return {
      plain: `All floors added together may cover up to ${farMax} times the land.`,
      thai: `มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินไม่เกิน ${farMax === 8 ? '๘' : '๑๐'} : ๑`,
    };
  },
  OSR: (site) => {
    const { osrMin } = L.zoneLimits(site);
    return {
      plain: `Open land has to be at least ${Math.round(osrMin * 100)}% of all the floors added together, so more floors need more open land.`,
      thai: `มีอัตราส่วนของที่ว่างต่อพื้นที่อาคารรวมไม่น้อยกว่าร้อยละ${osrMin === 0.04 ? 'สี่' : 'สาม'}`,
    };
  },
  OPEN_MIN: (site) => (homes(site)
    ? { plain: site.use === 'hotel' ? 'Hotels count as places to live, even for short stays, so 30% of the land stays open to the sky.' : 'With homes in the building, 30% of the land stays open to the sky.', thai: 'อาคารอยู่อาศัย ต้องมีที่ว่างไม่น้อยกว่า ๓๐ ใน ๑๐๐ ส่วนของพื้นที่ที่ดิน' }
    : { plain: 'Without homes, 10% of the land stays open to the sky.', thai: 'อาคารอื่นซึ่งไม่ได้ใช้เป็นที่อยู่อาศัย ต้องมีที่ว่างไม่น้อยกว่า ๑๐ ใน ๑๐๐ ส่วนของพื้นที่ที่ดิน' }),
  PLANTED: () => ({
    plain: 'Half of the open land has to be soil that rain soaks into, with plants on it.',
    thai: 'ให้มีพื้นที่น้ำซึมผ่านได้เพื่อปลูกต้นไม้ไม่น้อยกว่าร้อยละห้าสิบของพื้นที่ว่าง',
  }),
  ROAD_SETBACK: ({ governing: { road } }) => ({
    plain: `Beside a road ${m(road.rowWidthM)} wide, the building stands ${m(legalRoadSetback(road.rowWidthM))} back from the edge of the road.`,
    thai: ROAD_THAI(road.rowWidthM),
  }),
  SIDE_OPENINGS: () => ({
    plain: 'A wall with windows stays 2 m from the neighbour, or 3 m once it is more than 9 m high.',
    thai: 'สำหรับชั้น ๒ ลงมาหรือสูงไม่เกิน ๙ เมตร ต้องอยู่ห่างเขตที่ดินไม่น้อยกว่า ๒ เมตร และสำหรับชั้น ๓ ขึ้นไปหรือสูงเกิน ๙ เมตร ต้องห่างไม่น้อยกว่า ๓ เมตร',
  }),
  SIDE_BLANK: () => ({
    plain: 'A wall without windows stays 1 m from the neighbour, or 2 m once the building is more than 15 m high.',
    thai: 'อาคารที่มีความสูงเกิน ๑๕ เมตร ต้องมีที่ว่างโดยรอบอาคารไม่น้อยกว่า ๒ เมตร',
  }),
  HEIGHT_2H: () => ({
    plain: 'No part of the building may be higher than twice its distance to the far side of the road.',
    thai: 'ความสูงของอาคารไม่ว่าจากจุดหนึ่งจุดใด ต้องไม่เกินสองเท่าของระยะราบ วัดจากจุดนั้นไปตั้งฉากกับแนวเขตด้านตรงข้ามของถนนสาธารณะที่อยู่ใกล้อาคารนั้นที่สุด',
  }),
  MR33_TRIGGER: () => ({
    plain: 'From 23 m up, or from 10,000 m² of floors, a building counts as a high-rise and gets stricter rules.',
    thai: '“อาคารสูง” หมายความว่า อาคารที่บุคคลอาจเข้าอยู่หรือเข้าใช้สอยได้โดยมีความสูงตั้งแต่ 23.00 เมตรขึ้นไป',
  }),
  MR33_PERIMETER: () => ({
    plain: 'A high-rise stays 6 m from every neighbour and from the road, below ground too.',
    thai: 'ส่วนที่เป็นขอบเขตนอกสุดของอาคารสูงหรืออาคารขนาดใหญ่พิเศษไม่ว่าจะอยู่ในระดับเหนือพื้นดินหรือต่ำกว่าระดับพื้นดินต้องห่างจากเขตที่ดินของผู้อื่นหรือถนนสาธารณะไม่น้อยกว่า 6.00 เมตร',
  }),
  MR33_FIRE_ROAD: () => ({
    plain: 'A clear road 6 m wide has to run all the way round, so fire engines can get anywhere.',
    thai: 'อาคารสูงหรืออาคารขนาดใหญ่พิเศษต้องจัดให้มีถนนที่มีผิวการจราจรกว้างไม่น้อยกว่า 6.00 เมตร ที่ปราศจากสิ่งปกคลุมโดยรอบอาคาร เพื่อให้รถดับเพลิงสามารถเข้าออกได้โดยสะดวก',
  }),
  MR33_ROAD_WIDTH: () => ({
    plain: 'A high-rise needs a road 10 m wide, or 18 m once its floors add up to more than 30,000 m².',
    thai: 'ติดถนนสาธารณะที่มีเขตทางกว้างไม่น้อยกว่า 10.00 เมตร ยาวต่อเนื่องกันโดยตลอดจนไปเชื่อมต่อกับถนนสาธารณะอื่นที่มีเขตทางกว้างไม่น้อยกว่า 10.00 เมตร',
  }),
  MR33_FRONTAGE: () => ({
    plain: 'One side of the land has to touch that road for at least 12 m.',
    thai: 'ต้องมีด้านหนึ่งด้านใดของที่ดินนั้นยาวไม่น้อยกว่า 12.00 เมตร ติดถนนสาธารณะ',
  }),
  MR33_FIRE_ACCESS: () => ({
    plain: 'A clear way 12 m wide leads from the road to the building for fire engines.',
    thai: 'ต้องมีความกว้างไม่น้อยกว่า 12.00 เมตร ยาวต่อเนื่องกันโดยตลอดจนถึงบริเวณที่ตั้งของอาคาร และที่ดินนั้นต้องว่างเพื่อสามารถใช้เป็นทางเข้าออกของรถดับเพลิงได้โดยสะดวกด้วย',
  }),
  WATER_SETBACK: () => ({
    plain: 'Buildings stay 3 m back from a canal under 10 m wide, and 6 m from a wider one.',
    thai: 'ถ้าแหล่งน้ำสาธารณะนั้นมีความกว้างน้อยกว่า 10 เมตร ต้องร่นแนวอาคารให้ห่างจากเขตแหล่งน้ำสาธารณะนั้นไม่น้อยกว่า 3 เมตร แต่ถ้าแหล่งน้ำสาธารณะนั้นมีความกว้างตั้งแต่ 10 เมตรขึ้นไป ต้องร่นแนวอาคารให้ห่างจากเขตแหล่งน้ำสาธารณะนั้นไม่น้อยกว่า 6 เมตร',
  }),
  RATCHADA_STRIP: () => ({ plain: 'A special rule for Ratchadaphisek Road keeps the first 15 m beside it clear.', thai: null }),
  PLAN_USE_ROAD: () => ({ plain: 'Big offices, shops and hotels need a wide road, or a train station within 500 m.', thai: null }),
  BLOCK_SPACING: () => ({
    plain: 'Two buildings on one plot keep 4 to 6 m between them, more when they are taller.',
    thai: 'อาคารที่มีความสูงเกิน 9 เมตร แต่ไม่ถึง 23 เมตร ผนังหรือระเบียงของอาคารต้องอยู่ห่างจากผนังหรือระเบียงของอาคารอื่นที่มีความสูงเกิน 9 เมตร แต่ไม่ถึง 23 เมตร ไม่น้อยกว่า 6 เมตร',
  }),
  REAR_PASSAGE: () => ({
    plain: 'A path 2 m wide, open to the sky, runs behind the building.',
    thai: 'อาคารพาณิชย์ โรงงานอุตสาหกรรม และอาคารสาธารณะจะต้องมีที่ว่างโดยปราศจากสิ่งปกคลุมเป็นทางเดินหลังอาคารได้ถึงกัน กว้างไม่น้อยกว่า ๒ เมตร',
  }),
  ROAD_FACE_LENGTH: () => ({
    plain: 'More than an eighth of the outside wall has to face the road, within 20 m of it.',
    thai: 'แนวอาคารด้านที่ประชิดติดริมทางสาธารณะ ต้องมีความยาวมากกว่า ๑ ใน ๘ ส่วนของความยาวเส้นรอบรูปภายนอกของอาคาร',
  }),
  PARKING: (site) => {
    const split = site.retailKind === 'department-store';
    if (site.use === 'hotel') {
      return {
        plain: 'Ten spaces for the first 30 rooms, one for every 5 rooms up to 100, then one for every 10. The whole building also needs one for every 120 m².',
        thai: 'โรงแรมที่มีห้องพักไม่เกิน 100 ห้อง ให้มีที่จอดรถไม่น้อยกว่า 10 คัน สำหรับห้องพัก 30 ห้องแรก ส่วนที่เกิน 30 ห้องให้มีที่จอดรถ 1 คันต่อจำนวนห้องพัก 5 ห้อง',
      };
    }
    return site.use === 'office'
      ? { plain: 'One space for every 60 m² of offices.', thai: 'สำนักงาน ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 60 ตารางเมตร' }
      : site.use === 'condo'
        ? { plain: 'One space for every home of 60 m² or more, and at least one for every 120 m² of the whole building.', thai: 'อาคารขนาดใหญ่ ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 120 ตารางเมตร' }
        : split
          ? { plain: 'Shops split between sellers count as a department store from 300 m²: one space for every 20 m².', thai: 'อาคารสรรพสินค้า ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 20 ตารางเมตร' }
          : { plain: 'One space for every 60 m² of shops.', thai: 'อาคารพาณิชย์ ให้มีที่จอดรถ 1 คันต่อพื้นที่อาคาร 60 ตารางเมตร' };
  },
};

export const lawOf = (check: Check, site: Site, plan: Proposal): Law => LAWS[check.id](site, plan, check);
