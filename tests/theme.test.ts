import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTheme,resolveTheme} from '../src/theme/preferences.ts';
test('valid stored themes are preserved; unknown settings default to the established dark theme',()=>{
 for(const theme of ['dark','light','system'] as const)assert.equal(parseTheme(theme),theme);
 for(const value of [undefined,null,'','unknown'])assert.equal(parseTheme(value),'dark');
});
test('system preference follows device appearance; explicit preferences override it',()=>{
 assert.equal(resolveTheme('system',true),'dark');
 assert.equal(resolveTheme('system',false),'light');
 assert.equal(resolveTheme('dark',false),'dark');
 assert.equal(resolveTheme('light',true),'light');
});
