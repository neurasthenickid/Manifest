import ts from 'typescript';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
const residual=[],englishUI=[],files=[],used=new Set();
const legacy={
 'integrations/ical.ts':new Set(['Без названия']),
 'integrations/vtodo.ts':new Set(['Сфера: ','Плановый день: ','Плановый период: ']),
 'model.ts':new Set(['Семья','Быт','Работа','Учёба','Я']),
 'notes.ts':new Set(['## Фокус недели\n\n\n## Итоги недели\n\n\n','## Намерения месяца\n\n\n## Итоги месяца\n\n\n','## Направления квартала\n\n\n## Итоги квартала\n\n\n','## Образ года\n\n\n## Итоги года\n\n\n','## Свободные записи\n\n','Фокус недели','Итоги недели','Намерения месяца','Итоги месяца','Направления квартала','Итоги квартала','Образ года','Итоги года']),
 'settings.ts':new Set(['01 День','02 Неделя','03 Месяц','04 Квартал','05 Год']),
 'ui/free-notes-position.ts':new Set(['## Свободные записи'])
};
async function scan(dir='src'){
 for(const f of await readdir(dir,{withFileTypes:true})){
  const path=dir+'/'+f.name;if(f.isDirectory()){if(f.name!=='i18n')await scan(path);continue;}if(!path.endsWith('.ts'))continue;
  files.push(path);const source=await readFile(path,'utf8'),sf=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);
  function visit(n){
   if(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n)||[ts.SyntaxKind.TemplateHead,ts.SyntaxKind.TemplateMiddle,ts.SyntaxKind.TemplateTail].includes(n.kind)){
    const item={path,line:sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1,text:n.text};
    if(/[А-Яа-яЁё]/.test(n.text)){if(!legacy[path.slice(4)]?.has(n.text))throw Error('Unclassified Cyrillic source atom: '+JSON.stringify(item));residual.push(item);}
    // Inspect literal English too, at text-bearing UI call sites; CSS classes, IDs and input types are excluded by argument position.
    const p=n.parent;if(ts.isCallExpression(p)){
     const name=p.expression.getText(sf),arg=p.arguments.indexOf(n),isText=name==='el'?arg===2:['button','field','select','section'].includes(name)?arg===1:['uiReadText','readText','uiLiveText'].includes(name)?arg===0:false;
     if(isText&&/[A-Za-z]/.test(n.text)&&!/[А-Яа-яЁё]/.test(n.text)){englishUI.push(item);if(!['Manifest','Daily Notes'].includes(n.text))throw Error('Unclassified English UI literal: '+JSON.stringify(item));}
     if(['i18nT','t','message','i18nMessage'].includes(name)&&arg===0)used.add(n.text);
    }
   }
   ts.forEachChild(n,visit);
  }visit(sf);
 }
}
await scan();
const source=await readFile('src/i18n/messages.ts','utf8'),sf=ts.createSourceFile('messages.ts',source,ts.ScriptTarget.Latest,true),keys=[];
function rows(n){if(ts.isArrayLiteralExpression(n)&&n.elements.length===9&&ts.isStringLiteral(n.elements[0]))keys.push(n.elements[0].text);ts.forEachChild(n,rows);}rows(sf);
if(keys.length<1000||new Set(keys).size!==keys.length)throw Error('Invalid catalog inventory');
const missing=[...used].filter(k=>!keys.includes(k));if(missing.length)throw Error('Unknown message keys: '+missing);
await mkdir('test-results/localization',{recursive:true});
await writeFile('test-results/localization/coverage.json',JSON.stringify({status:'PASS',languages:['ru','en','de','fr','nl','pl','es','pt'],keysPerLanguage:keys.length,translatedMessages:keys.length*8,sourceFiles:files.length,unclassifiedCyrillicAtoms:0,unclassifiedEnglishUILiterals:0,englishBrandLiterals:englishUI,preservedDataAndLegacyAtoms:residual,method:'AST inventory of full strings and template pieces; explicit data/protocol/legacy allowlist; literal English UI call-site audit; typed keys and unit tests verify all catalog values/parameters. Does not claim native-speaker review or translate user content.',nativeSpeakerReview:'NOT RUN'},null,2)+'\n');
console.log(`Localization source inventory PASS: ${keys.length} messages x 8 languages; ${residual.length} classified legacy/data atoms.`);
