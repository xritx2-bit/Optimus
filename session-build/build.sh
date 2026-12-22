#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mvn -B dependency:build-classpath -Dmdep.outputFile=classpath.txt
CP="$(cat classpath.txt)"
bash ../paper-build/build-telemetry.sh
BASE=../paper-build/Optimus-2.1.1-telemetry-candidate.jar
mkdir -p out/paper out/velocity out/tool out/original out/test
javac --release 25 -proc:none -d out/test common/AuthPacket.java common/SessionConfig.java test/PacketTest.java test/SessionConfigTest.java
java -cp out/test PacketTest
java -cp out/test SessionConfigTest
javac --release 25 -proc:none -cp "$CP" -d out/paper common/AuthPacket.java common/SessionConfig.java paper/ProxySessions.java
javac --release 25 -proc:none -cp "$CP:AuthMeVelocity-4.3.0.jar" -d out/velocity common/AuthPacket.java common/SessionConfig.java velocity/OptimusVelocitySession.java
cp velocity/velocity-plugin.json out/velocity/
jar cf out/Optimus-Velocity-Session-candidate.jar -C out/velocity .
javac --release 25 -proc:none -cp "$CP" -d out/tool tool/PatchIntegration.java
unzip -p "$BASE" optimus/Integrations.class > out/original/Integrations.class
java -cp "out/tool:$CP" PatchIntegration out/original/Integrations.class out/Integrations.class
mkdir -p out/paper/optimus
cp out/Integrations.class out/paper/optimus/
cp "$BASE" out/Optimus-Survival-2.1.1-auth-candidate.jar
jar uf out/Optimus-Survival-2.1.1-auth-candidate.jar -C out/paper .
# Verify JVM bytecode and preserve unrelated JAR contents.
java -cp "$CP:$BASE:out/paper" org.objectweb.asm.util.CheckClassAdapter out/Integrations.class > out/verify.log 2>&1
test ! -s out/verify.log || { cat out/verify.log; exit 1; }
python3 - <<'PY'
from zipfile import ZipFile
with ZipFile('../paper-build/Optimus-2.1.0-installed.jar') as a, ZipFile('out/Optimus-Survival-2.1.1-auth-candidate.jar') as b:
    old={n:a.read(n) for n in a.namelist() if not n.endswith('/')}
    new={n:b.read(n) for n in b.namelist() if not n.endswith('/')}
    assert set(old)<=set(new), 'Missing files'
    assert {n for n in old if old[n]!=new[n]}=={'optimus/Pulse.class','optimus/Integrations.class'}
    assert all(n.startswith('optimus/session/') for n in set(new)-set(old)), 'Unexpected file'
    print('Original relay, commands, and all unrelated classes preserved.')
PY
sha256sum out/*.jar
