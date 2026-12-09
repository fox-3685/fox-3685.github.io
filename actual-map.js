(function(){
  'use strict';

  function indexMap(snapshot){
    if(!snapshot || !Array.isArray(snapshot.cities) || !Array.isArray(snapshot.flags))
      throw Error('The map is incomplete. Reload it before saving.');
    const occupied=new Set();
    function place(point,width){
      if(!point || ![point.x,point.y].every(n=>Number.isInteger(n) && n>=0 && n+width<=1201))
        throw Error('Keep every occupied tile between 0 and 1200.');
      const {x,y}=point;
      for(let i=x;i<x+width;i++)for(let j=y;j<y+width;j++){
        const tile=i+','+j;
        if(occupied.has(tile))throw Error('Two objects overlap. Move one before saving.');
        occupied.add(tile);
      }
      const position={x,y};
      if(point.tag!==undefined && point.tag!=='FOX'){
        if(typeof point.tag!=='string' || !/^(?:[\p{L}\p{N}]{1,4}|\?)$/u.test(point.tag))
          throw Error('Use 1 to 4 letters or digits for the alliance tag, or ? if unknown.');
        position.tag=point.tag;
      }
      return position;
    }
    const hq=place(snapshot.hq,3),cities=new Map(),flags=new Map();
    for(const city of snapshot.cities){
      const position=place(city,2),name=city.name;
      if(typeof name!=='string' || !name.trim() || name!==name.trim() ||
          Array.from(name).length>80 || /\p{Cc}/u.test(name))
        throw Error('Enter a player name of 1 to 80 characters without leading or trailing spaces.');
      const key=name.toLowerCase();
      if(cities.has(key))throw Error('Each player name can appear only once.');
      cities.set(key,{...position,name});
    }
    for(const flag of snapshot.flags){
      const position=place(flag,1);
      flags.set(position.x+','+position.y,position);
    }
    const layout=snapshot.layout;
    if(layout!==undefined){
      if(!layout || !Array.isArray(layout.fixtures))throw Error('Reload the map before saving its settings.');
      const widths={hq:3,building:3,node:2,obstacle:1};
      for(const fixture of layout.fixtures){
        if(!Object.hasOwn(widths,fixture.type))throw Error('Unknown map element.');
        place(fixture,widths[fixture.type]);
      }
    }
    return {hq,cities,flags,layout};
  }

  function matches(a,b){
    return !!a && a.x===b.x && a.y===b.y && a.tag===b.tag && a.name===b.name;
  }
  function equalEntries(a,b){
    if(a.size!==b.size)return false;
    for(const [key,point] of b)if(!matches(a.get(key),point))return false;
    return true;
  }
  function jsonEqual(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&jsonEqual(a[key],b[key]));
  }
  function same(a,b){
    try{
      const left=indexMap(a),right=indexMap(b);
      return matches(left.hq,right.hq) && equalEntries(left.cities,right.cities) &&
        equalEntries(left.flags,right.flags) && jsonEqual(left.layout,right.layout);
    }catch(invalid){return false;}
  }

  // The RPC replaces cities by case-insensitive name and flags by coordinates.
  // A rename removes the old key only if no other city now uses that name.
  function batch(base,edited){
    const before=indexMap(base),after=indexMap(edited);
    const changes={hq:after.hq,cities:[],flags:[],removedCities:[],removedFlags:[]};
    for(const kind of ['cities','flags']){
      for(const [key,point] of after[kind]){
        if(!matches(before[kind].get(key),point))changes[kind].push(point);
      }
      for(const [key,point] of before[kind]){
        if(after[kind].has(key))continue;
        if(kind==='cities')changes.removedCities.push({name:point.name});
        else changes.removedFlags.push({x:point.x,y:point.y});
      }
    }
    if(Object.values(changes).some(rows=>Array.isArray(rows) && rows.length>500))
      throw Error('Save fewer changes at once. Each list can contain up to 500 entries.');
    return changes;
  }

  const api={batch,same};
  if(typeof window!=='undefined')window.FOXMapChanges=api;
  if(typeof module!=='undefined' && module.exports)module.exports=api;
})();
