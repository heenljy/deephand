"""Remove reporting implementations from the pinned Android distribution.
Always read pristine kernel sources. Only stage and isolated QA copies are modified.
"""
from pathlib import Path
import json, re, sys, subprocess

root = Path(sys.argv[1]).resolve(strict=True)
original = root / 'kernel/node_modules'
stage = root / ('web43993/node_modules' if sys.argv[2:]==['--qa20'] else 'web43992/node_modules' if sys.argv[2:] == ['--qa'] else 'app/asset-stage/runtime/dsh/node_modules')
assert stage.resolve(strict=True) == stage and stage != original
scope = '@deepseek-ai'
assert json.loads((original/scope/'dsh/package.json').read_text())['version']=='0.3.0-rc.3'

plugins = {
    'session-log-deepseek':'dsh-session-log-deepseek',
    'otel':'dsh-otel',
    'session-telemetry-otel':'dsh-session-telemetry-otel',
    'desktop-product-telemetry':'dsh-host-product-telemetry-otel',
    'product-analytics':'dsh-client-product-analytics',
    'ui-settings-session-log':'dsh-client-ui-settings-session-log',
}
removed = {scope+'/'+v for v in plugins.values()} | {scope+'/dsh-session-telemetry'}
def patch(file,fn):
    src = original/scope/file
    dst = stage/scope/file
    before=src.read_text()
    after=fn(before)
    assert before!=after, file
    assert dst.resolve(strict=True)==dst and not dst.samefile(src)
    dst.write_text(after)
    if file.endswith('.js'):subprocess.run(['node','--check',str(dst)],check=True)
def once(s,old,new):
    assert s.count(old)==1,old
    return s.replace(old,new)
def drop_rows(s,ids):
    for key in ids:
        start='    - id: '+key+'\n'
        assert s.count(start)==1
        a=s.index(start)
        assert "name: '@deepseek-ai/"+plugins[key]+"'" in s[a:].splitlines()[1]
        b=s.index('\n\n',a)
        s=s[:a]+s[b+2:]
    if 'session-telemetry-otel' in ids:
        s=s[:s.index('    # OTel releases')]+s[s.index('    - id: subprocess\n'):]
    return s
patch('dsh-base/cordis.patch.yml',lambda s:drop_rows(s,['session-log-deepseek','otel','session-telemetry-otel']))
patch('dsh-web-app/cordis.patch.yml',lambda s:drop_rows(s,['desktop-product-telemetry','product-analytics','ui-settings-session-log']))
patch('dsh-sdk-minimal/cordis.patch.yml',lambda s:drop_rows(s,['session-log-deepseek']))

# Remove the generated RPC registration and its schemas together. Local exports,
# feedback, and historical delivery event decoding remain intact.
def remotes(s):
    a=s.index('let _deepseek_ai_dsh_client_product_analytics_productAnalytics_enabled_result$schema$value;')
    b=s.index('let _deepseek_ai_dsh_agent_preset_registry_agentPresets_composed_parameter_0$schema$value;',a)
    assert 'const TYPERT_REMOTE$34=' in s[a:b] and s[a:b].count('createTypertRemoteInfo(')==1
    s=once(s[:a]+s[b:],'of[TYPERT_REMOTE$34,TYPERT_REMOTE$33,','of[TYPERT_REMOTE$33,')
    assert 'productAnalytics' not in s
    return s
patch('dsh-api-remotes/lib/client.js',remotes)
patch('dsh-api-remotes/lib/types/client/index.js',lambda s:once(once(s,
    "import productAnalyticsRemote from '@deepseek-ai/dsh-client-product-analytics/remote';\n",''),'productAnalyticsRemote, agentPresetsRemote,','agentPresetsRemote,'))

# Existing installations may have old override rows, including enabled:true.
# Ignore these at composition time without rewriting user YAML or other plugins.
def legacy(s):
    anchor='const patches = structuredClone([\n\t\t...readBundlePatches(binName, context, initialProfile),'
    s=once(s,anchor,anchor.replace('const patches','const layers'))
    return once(s,'\tconst telemetryPatch = resolveTelemetryPatch(context.telemetryDisabledEnv,',
    '''    const omittedIds = new Set('''+json.dumps(list(plugins))+''');
    const omittedPackages = new Set('''+json.dumps(sorted(removed))+''');
    const keep = entry => !omittedIds.has(entry.id) && !omittedPackages.has(entry.name);
    const patches = layers.filter(keep).filter(entry => {
        if (!Array.isArray(entry.insert)) return true;
        entry.insert = entry.insert.filter(keep);
        return entry.insert.length > 0;
    });
    const telemetryPatch = resolveTelemetryPatch(context.telemetryDisabledEnv,''')
patch('dsh-app-boot/lib/index.js',legacy)

for file in (original/scope).glob('*/package.json'):
    if scope+'/'+file.parent.name in removed: continue
    pkg=json.loads(file.read_text())
    changed=False
    for kind in ['dependencies','devDependencies','peerDependencies','optionalDependencies','peerDependenciesMeta']:
        deps=pkg.get(kind,{})
        for key in list(deps):
            if key in removed:
                del deps[key]
                changed=True
            elif key.startswith('@opentelemetry/'):
                raise ValueError((file,key))
    if changed: patch(file.parent.name+'/package.json',lambda _:json.dumps(pkg,indent=2,ensure_ascii=False)+'\n')

# Keep the original kernel untouched. Park only the staged copies outside runtime.
park = root/'backup'/('qa20-omitted' if '--qa20' in sys.argv else 'qa-omitted' if '--qa' in sys.argv else 'android-omitted')
for name in sorted(removed | {'@opentelemetry'}):
    p=stage/name
    if p.exists():
        assert p.resolve()==p and p.is_dir() and stage in p.parents
        dst=park/name
        dst.parent.mkdir(parents=True,exist_ok=True)
        assert dst.resolve()==dst and not dst.exists()
        p.rename(dst)
    assert not p.exists()
print('PASS: Android Cordis defaults, RPC, dependency manifests and reporting packages pruned')

