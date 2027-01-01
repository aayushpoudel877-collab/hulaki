/** Names and local metre coordinates extracted from the retained Pokhara OSM
 * snapshot in public/data/phewa/osm.json. Landmarks are map anchors, not scans. */
export const REAL_PLACES = [
  {name:'Khahare Chowk',x:1224,z:538,kind:'Junction'},
  {name:'Hallan Chowk',x:1105.7,z:943,kind:'Junction'},
  {name:'Devisthan Mandir',x:870.7,z:1116.9,kind:'Temple'},
  {name:'Taal Barahi Temple Island',x:681.6,z:1667.7,kind:'Island'},
  {name:'Ratna Mandir',x:1196.5,z:1806.5,kind:'Historic site'},
  {name:'Basundhara Park',x:1771.6,z:2174.8,kind:'Park'},
  {name:'Komagane Friendship Park',x:1951.6,z:2378.7,kind:'Park'},
  {name:'World Peace Pagoda',x:-173.1,z:2379,kind:'Monument'},
  {name:'Old Paragliding Landing Zone',x:-1210.4,z:-487.6,kind:'Field'}
] as const
export function satelliteDraw(c:CanvasRenderingContext2D,image:HTMLImageElement|null,span:number){
  if(image?.complete&&image.naturalWidth)c.drawImage(image,-span/2,-span/2,span,span)
}
