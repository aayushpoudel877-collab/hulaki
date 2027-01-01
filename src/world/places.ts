export type RegionId = 'phewa' | 'bhaktapur' | 'kagbeni' | 'langtang' | 'khumbu'
export type Ground = 'grass' | 'forest' | 'alpine' | 'trail' | 'scree' | 'pebbles' | 'cliff' | 'rocky' | 'snow' | 'sand' | 'brick' | 'flagstone'
export type Plant = 'broad' | 'pine' | 'fir' | 'bamboo' | 'banana' | 'poplar' | 'willow' | 'juniper' | 'shrub'
export type Mix = Partial<Record<Ground, number>>

export interface Place {
  id: RegionId
  /** Eight ground materials, in the order of the splat channels. */
  layers: Ground[]
  /** Ground mix for each land cover class (1 tree ... 10 moss). */
  cover: Record<number, Mix>
  path: Mix
  square: Mix
  river: { width: number; depth: number; bed: Mix; braids: number }
  stream: number
  /** Remove buildings from the elevation model by taking the low points around them. */
  clean: number
  rough: number
  terraces: boolean
  steep: Ground
  flora: { kind: Plant; cover: number[]; perHa: number; size: [number, number]; slope?: number; below?: number }[]
  /** Flat ground for landmarks: x, z, radius, blend and an optional height offset. */
  pads: [number, number, number, number, number?][]
  town: 'pokhara' | 'newar' | 'mustang' | 'langtang' | 'khumbu'
  /** Footprints that get a hand-built landmark: x, z, radius. */
  skip: [number, number, number][]
  /** Where walls get modelled windows, doors and struts: x, z, radius. */
  detail: [number, number, number][]
}

const wild = { braids: 0, depth: 1.4 }
export const PLACES: Record<RegionId, Place> = {
  phewa: {
    id: 'phewa', layers: ['grass', 'forest', 'trail', 'cliff', 'pebbles', 'sand', 'flagstone', 'scree'],
    cover: {
      1: { forest: 1 }, 2: { forest: 0.5, grass: 0.5 }, 3: { grass: 1 }, 4: { grass: 0.45, sand: 0.55 }, 5: { trail: 0.45, sand: 0.35, grass: 0.2 },
      6: { trail: 0.6, pebbles: 0.4 }, 8: { pebbles: 0.6, sand: 0.4 }, 9: { grass: 0.7, sand: 0.3 },
    },
    path: { trail: 1 }, square: { flagstone: 1 }, river: { ...wild, width: 12, bed: { pebbles: 1 } }, stream: 2.2,
    clean: 0.8, rough: 0.6, terraces: true, steep: 'cliff', town: 'pokhara',
    flora: [
      { kind: 'broad', cover: [1], perHa: 62, size: [7, 16] }, { kind: 'pine', cover: [1], perHa: 16, size: [11, 19], slope: 0.2 },
      { kind: 'broad', cover: [2, 3, 4], perHa: 3.2, size: [4, 9] }, { kind: 'bamboo', cover: [1, 3, 4], perHa: 2.4, size: [6, 10] },
      { kind: 'banana', cover: [4, 5], perHa: 3, size: [2.4, 4] }, { kind: 'broad', cover: [5], perHa: 7, size: [4, 9] },
      { kind: 'shrub', cover: [1, 2, 3], perHa: 30, size: [0.8, 2.2] },
    ],
    pads: [[226, -2632, 9, 8], [494, -2343, 22, 26], [412, 149, 40, 40], [681, 1667, 26, 12], [-173, 2379, 34, 20], [-353, 1633, 9, 8]],
    skip: [[681, 1667, 30], [-173, 2379, 32]],
    detail: [[1224,538,325],[1190,780,360],[1122,1050,340],[1460,1590,360],[870, 1590, 220], [-330, 1600, 100], [226, -2632, 90], [-1210, -488, 90]],
  },
  bhaktapur: {
    id: 'bhaktapur', layers: ['brick', 'flagstone', 'trail', 'grass', 'sand', 'forest', 'scree', 'pebbles'],
    cover: {
      1: { forest: 0.6, grass: 0.4 }, 2: { grass: 1 }, 3: { grass: 1 }, 4: { grass: 0.4, sand: 0.6 }, 5: { brick: 0.35, trail: 0.4, sand: 0.25 },
      6: { trail: 0.6, sand: 0.4 }, 8: { pebbles: 1 }, 9: { grass: 1 },
    },
    path: { brick: 1 }, square: { brick: 0.55, flagstone: 0.45 }, river: { ...wild, width: 9, bed: { pebbles: 0.6, sand: 0.4 } }, stream: 2,
    clean: 1, rough: 0.12, terraces: false, steep: 'trail', town: 'newar',
    flora: [{ kind: 'broad', cover: [1, 2, 3, 4], perHa: 14, size: [4, 9] }, { kind: 'broad', cover: [5], perHa: 1.2, size: [4, 8] }, { kind: 'shrub', cover: [1, 2, 3], perHa: 20, size: [0.6, 1.4] }],
    pads: [[60, 48, 38, 14], [-59, -40, 46, 16], [-106, 200, 20, 10], [647, -204, 26, 12]],
    skip: [[56, 32, 11], [66, 67, 9], [-2, -54, 6]],
    detail: [[40, 40, 130], [-59, -40, 95], [-106, 200, 75], [-40, 110, 70]],
  },
  kagbeni: {
    id: 'kagbeni', layers: ['alpine', 'trail', 'scree', 'pebbles', 'cliff', 'sand', 'flagstone', 'grass'],
    cover: {
      1: { grass: 0.7, sand: 0.3 }, 2: { alpine: 0.5, scree: 0.2, sand: 0.3 }, 3: { alpine: 0.6, sand: 0.4 }, 4: { grass: 0.6, sand: 0.4 }, 5: { sand: 0.55, trail: 0.3, flagstone: 0.15 },
      6: { sand: 0.4, scree: 0.35, alpine: 0.25 }, 7: { scree: 1 }, 8: { pebbles: 1 }, 9: { alpine: 1 }, 10: { alpine: 1 },
    },
    path: { trail: 0.7, sand: 0.3 }, square: { flagstone: 0.7, sand: 0.3 }, river: { width: 13, depth: 0.7, bed: { pebbles: 0.85, sand: 0.15 }, braids: 3 }, stream: 2.4,
    clean: 0.7, rough: 0.75, terraces: false, steep: 'cliff', town: 'mustang',
    flora: [{ kind: 'poplar', cover: [1, 4], perHa: 26, size: [6, 12] }, { kind: 'willow', cover: [1, 4, 5], perHa: 9, size: [4, 7] }, { kind: 'shrub', cover: [2, 3, 6], perHa: 34, size: [0.3, 0.8] }],
    pads: [[446, -848, 15, 6], [480, -813, 6, 5], [738, -1193, 9, 6]],
    skip: [[446, -848, 12], [480, -813, 5], [738, -1193, 8]],
    detail: [[500, -840, 150], [310, -753, 50], [-501, 1283, 60]],
  },
  langtang: {
    id: 'langtang', layers: ['alpine', 'forest', 'trail', 'scree', 'cliff', 'rocky', 'snow', 'flagstone'],
    cover: {
      1: { forest: 1 }, 2: { alpine: 0.55, rocky: 0.45 }, 3: { alpine: 0.85, rocky: 0.15 }, 4: { alpine: 0.6, trail: 0.4 }, 5: { trail: 0.5, alpine: 0.3, scree: 0.2 },
      6: { scree: 0.7, rocky: 0.3 }, 7: { snow: 1 }, 8: { scree: 1 }, 9: { alpine: 1 }, 10: { alpine: 0.5, rocky: 0.5 },
    },
    path: { trail: 1 }, square: { flagstone: 0.6, trail: 0.4 }, river: { ...wild, width: 11, depth: 2.2, bed: { scree: 0.7, rocky: 0.3 } }, stream: 2,
    clean: 0.4, rough: 1.1, terraces: false, steep: 'cliff', town: 'langtang',
    flora: [{ kind: 'fir', cover: [1], perHa: 85, size: [8, 18], below: 3900 }, { kind: 'juniper', cover: [2, 3], perHa: 24, size: [0.6, 1.8] }, { kind: 'shrub', cover: [1, 2, 3], perHa: 60, size: [0.5, 1.3] }],
    pads: [[1163, -215, 9, 6]],
    skip: [[183, -118, 60]],
    detail: [[1372, -195, 190], [183, -118, 80]],
  },
  khumbu: {
    id: 'khumbu', layers: ['rocky', 'scree', 'trail', 'cliff', 'snow', 'pebbles', 'alpine', 'sand'],
    cover: {
      1: { alpine: 1 }, 2: { alpine: 0.6, rocky: 0.4 }, 3: { alpine: 0.6, rocky: 0.4 }, 4: { rocky: 1 }, 5: { trail: 0.6, scree: 0.4 }, 6: { scree: 0.55, rocky: 0.45 },
      7: { snow: 1 }, 8: { snow: 0.6, pebbles: 0.4 }, 9: { alpine: 1 }, 10: { alpine: 0.4, rocky: 0.6 },
    },
    path: { trail: 1 }, square: { trail: 1 }, river: { ...wild, width: 5, bed: { pebbles: 1 } }, stream: 1.6,
    clean: 0.5, rough: 1.2, terraces: false, steep: 'cliff', town: 'khumbu',
    flora: [],
    pads: [[-55, -754, 4, 5]],
    skip: [],
    detail: [[-7, 923, 110]],
  },
}
