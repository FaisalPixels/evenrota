import { describe, expect, it } from 'vitest';
import { parsePersonGrid } from './personGrid';
import { prefillCodeConventions, resolveCodeMeaning, unresolvedCodeTokens, diffCodesImport, codeTokenKey } from './codes';

describe('217a reviewed code conventions', () => {
  const p=()=>parsePersonGrid([['Name','2026-04-01','2026-04-02'],['Test One','SL',''],['Test Two','OFF','و١']]);
  it('never guesses SL, OFF, D, N or blanks without a reviewed convention', () => {
    for(const token of ['SL','OFF','D','N','']) expect(resolveCodeMeaning(token,{tokens:[],blank:{kind:'unknown'}})).toEqual({kind:'unknown'});
    expect(unresolvedCodeTokens(p(),{tokens:[],blank:{kind:'unknown'}})).toEqual(['SL','','OFF','و١']);
  });
  it('uses a once-per-file blank convention independently of OFF and an explicit leave vocabulary', () => {
    const conventions={tokens:[{token:'SL',meaning:{kind:'leave' as const,type:'Study leave'}},{token:'OFF',meaning:{kind:'off' as const}}],blank:{kind:'leave' as const,type:'Annual leave'}};
    expect(resolveCodeMeaning('',conventions)).toEqual({kind:'leave',type:'Annual leave'});
    expect(resolveCodeMeaning('SL',conventions)).toEqual({kind:'leave',type:'Study leave'});
    expect(unresolvedCodeTokens(p(),conventions)).toEqual(['و١']);
    expect(resolveCodeMeaning('SL',{tokens:[],blank:{kind:'off'}})).toEqual({kind:'unknown'});
  });
  it('prefills only reviewed department conventions, folds codes but preserves source spelling, dedupes honest identical entries', () => {
    const saved={tokens:[{token:'و1',meaning:{kind:'slot' as const,slotId:'night'}},{token:'و۱',meaning:{kind:'slot' as const,slotId:'night'}}],blank:{kind:'off' as const}};
    const c=prefillCodeConventions(p(),saved);
    expect(c.blank).toEqual({kind:'unknown'});expect(c.tokens.map(t=>t.token)).toEqual(['SL','OFF','و١']);
    expect(resolveCodeMeaning('و١',c)).toEqual({kind:'slot',slotId:'night'});
    expect(codeTokenKey(' n۱ ')).toBe('n1');expect(saved.tokens).toHaveLength(2);
  });
  it('conflicting folded conventions stay unknown and per-file meanings do not bleed', () => {
    const saved={tokens:[{token:'SL',meaning:{kind:'leave' as const,type:'Study'}},{token:'sl',meaning:{kind:'leave' as const,type:'Sick'}}],blank:{kind:'off' as const}};
    expect(resolveCodeMeaning('SL',prefillCodeConventions(p(),saved))).toEqual({kind:'unknown'});
    expect(resolveCodeMeaning('SL',{tokens:[{token:'SL',meaning:{kind:'leave',type:'Study'}}],blank:{kind:'unknown'}})).toEqual({kind:'leave',type:'Study'});
    expect(resolveCodeMeaning('SL',{tokens:[],blank:{kind:'unknown'}})).toEqual({kind:'unknown'});
  });
  it('unknown tokens gate readiness; explicit mappings and the blank decision clear it', () => {
    const conventions={tokens:[{token:'SL',meaning:{kind:'leave' as const,type:'Sick'}},{token:'OFF',meaning:{kind:'off' as const}},{token:'و١',meaning:{kind:'slot' as const,slotId:'night'}}],blank:{kind:'off' as const}};
    expect(unresolvedCodeTokens(p(),conventions)).toEqual([]);
    expect(unresolvedCodeTokens(p(),{...conventions,blank:{kind:'unknown'}})).toEqual(['']);
  });
  it('diffs sets of Calls per cell without losing second doctors and without mutating history', () => {
    const one={date:'2026-04-01',slotId:'day',doctorId:'a'};const two={...one,doctorId:'b'};const three={...one,slotId:'night'};
    const before=[one,two];const after=[two,three,three];const copy=JSON.stringify({before,after});
    const diff=diffCodesImport(before,after);
    expect(diff.counts).toEqual({added:1,removed:1,kept:1});
    expect(diff.cells).toEqual([{date:'2026-04-01',slotId:'day',added:[],removed:[one],kept:[two]},{date:'2026-04-01',slotId:'night',added:[three],removed:[],kept:[]}]);
    expect(JSON.stringify({before,after})).toBe(copy);expect(diffCodesImport([],[])).toEqual({cells:[],counts:{added:0,removed:0,kept:0}});
  });
});

describe('empty leave meaning', () => {
  it('keeps an unfilled free-text leave choice unresolved for token and blank', () => {
    const p=parsePersonGrid([['Name','2026-04-01','2026-04-02'],['Test One','SL','']]);
    expect(unresolvedCodeTokens(p,{tokens:[{token:'SL',meaning:{kind:'leave',type:''}}],blank:{kind:'leave',type:' '}})).toEqual(['SL','']);
  });
});
