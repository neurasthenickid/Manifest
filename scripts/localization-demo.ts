import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,isAbsolute,relative,resolve} from 'node:path';
import {NotesService} from '../src/notes';
import {RecordStore,type FileIO} from '../src/storage';
import {defaultSettings,normalizeSettings,PERIOD_TYPES} from '../src/settings';
import {HeaderCollection,HEADER_CATALOG,type HeaderIO} from '../src/headers/collection';
import {setLanguage,t} from '../src/i18n';
import {DEMO_DAY,localizationFixtureRecords} from './localization-fixture-records';

const destination=process.argv[2];
assert(destination,'Pass a new, isolated candidate directory');
const candidate=resolve(destination),vault=resolve(candidate,'Manifest Demo'),plugin='.obsidian/plugins/life-planner';
const runtime=['main.js','manifest.json','styles.css'] as const;
const proof=JSON.parse(await readFile('test-results/check.json','utf8')) as {status:string;codeVersion:string;light:Record<string,string>};
assert.equal(proof.status,'PASS');
const manifest=JSON.parse(await readFile('dist/light/manifest.json','utf8')) as {id:string;version:string};
assert.equal(manifest.id,'life-planner');assert.equal(manifest.version,proof.codeVersion);
for(const name of runtime){const path='dist/light/'+name;assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),proof.light[path]);}

// All notes and records are generated from synthetic fixtures. The source is never a working vault.
setLanguage('ru');
const settings=normalizeSettings(defaultSettings('ru'),{obsidianLanguage:'ru'});
settings.language='ru';settings.dailyNotes='disabled';settings.decoration.motion=false;
const files=new Map<string,string>();
const io:FileIO={
 read:async path=>files.get(path)??null,
 write:async(path,value)=>{files.set(path,value);},
 list:async prefix=>[...files.keys()].filter(path=>!prefix||path.startsWith(prefix+'/')),
 mkdir:async()=>{},
 create:async(path,value)=>{if(files.has(path))return false;files.set(path,value);return true;},
 replace:async(path,expected,value)=>{assert.equal(files.get(path),expected);files.set(path,value);}
};
const store=new RecordStore(io);await store.load();
const records=localizationFixtureRecords();for(const record of records)await store.save(record,0);
await store.reload();assert.deepEqual(store.issues,[]);for(const record of records)assert(store.get(record.id));
const notes=new NotesService(io,'Planner',()=>settings),paths:Partial<Record<typeof PERIOD_TYPES[number],string>>={};
await notes.ensureFoundation();
for(const type of PERIOD_TYPES){const path=await notes.ensurePeriod(type,DEMO_DAY);paths[type]=path;assert.equal((await notes.context(path)).type,type);}
const json=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
files.set(plugin+'/data.json',json(settings));
files.set('.obsidian/community-plugins.json',json(['life-planner']));
files.set('.obsidian/app.json',json({defaultViewMode:'preview',showInlineTitle:false,readableLineLength:false}));
files.set('.obsidian/appearance.json',json({theme:'obsidian',baseFontSize:16}));
files.set('Начать здесь.md',`# Manifest ${manifest.version}\n\nДемонстрационное хранилище с вымышленными записями.\n\n${PERIOD_TYPES.map(type=>`- [[${paths[type]!.slice(0,-3)}|${t(`period.${type}`)}]]`).join('\n')}\n\nОткройте дневную заметку и выберите **Настройки → Manifest → Язык интерфейса**. Проверьте открытые заметку и боковой календарь, затем перезапустите приложение. Названия демонстрационных записей сохранятся.\n\nСтатичная коллекция уже включена. Облачная синхронизация не настроена.\n`);
const inside=(path:string)=>{const result=resolve(vault,path),rel=relative(vault,result);assert(rel&&!rel.startsWith('..')&&!isAbsolute(rel));return result;};
const write=async(path:string,bytes:string|Uint8Array)=>{const target=inside(path);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes,{flag:'wx'});};
await mkdir(candidate);await mkdir(resolve(candidate,'plugin'));
for(const [path,value] of files)await write(path,value);
for(const name of runtime){await copyFile('dist/light/'+name,resolve(candidate,'plugin',name));await write(plugin+'/'+name,await readFile('dist/light/'+name));}
for(const name of ['LICENSE','IMAGE_LICENSE','THIRD_PARTY_NOTICES.md']){await copyFile(name,resolve(candidate,'plugin',name));await write(plugin+'/'+name,await readFile(name));}

const optional=async(path:string)=>{try{return await readFile(inside(path));}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}};
const arrayBuffer=(bytes:Buffer):ArrayBuffer=>Uint8Array.from(bytes).buffer;
const headerIO:HeaderIO={
 read:async path=>(await optional(path))?.toString('utf8')??null,
 write:(path,value)=>write(path,value),
 readBinary:async path=>{const bytes=await optional(path);return bytes?arrayBuffer(bytes):null;},
 writeBinary:(path,value)=>write(path,new Uint8Array(value)),
 mkdir:async path=>{await mkdir(inside(path),{recursive:true});}
};
const hashes=new Set(HEADER_CATALOG.files.map(file=>file.sha256));
const collection=new HeaderCollection(headerIO,plugin,{
 manifest:async()=>arrayBuffer(await readFile('src/headers/catalog.json')),
 image:async hash=>{assert(hashes.has(hash));return arrayBuffer(await readFile('collection-source/objects/'+hash+'.webp'));}
});
await collection.download();assert.equal(collection.state.phase,'installed',collection.state.message);
const unavailable=async()=>{throw Error('Offline verification');};
const offline=new HeaderCollection(headerIO,plugin,{manifest:unavailable,image:unavailable});
await offline.initialize();assert.equal(offline.state.phase,'installed');
for(const file of HEADER_CATALOG.files)assert(offline.resolve(file.path),file.path);
const verified={status:'PASS',version:manifest.version,fixtureRecords:records.length,periodNotes:paths,logicalHeaders:HEADER_CATALOG.files.length,uniqueStaticObjects:hashes.size,offlineCollection:'PASS',runtime:proof.light};
await writeFile(resolve(candidate,'vault-verification.json'),json(verified),{flag:'wx'});
console.log(json(verified));
