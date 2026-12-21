#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo 'fe55b93e6438185f6bc3afe5cbff40465dce2559c2546af924745a102f787dba  Optimus-2.1.0-installed.jar' | sha256sum -c -
mvn -B dependency:build-classpath -Dmdep.outputFile=classpath.txt
mkdir -p classes
javac --release 25 -cp "Optimus-2.1.0-installed.jar:$(cat classpath.txt)" -d classes src/optimus/Pulse.java
cp Optimus-2.1.0-installed.jar Optimus-2.1.1-telemetry-candidate.jar
jar uf Optimus-2.1.1-telemetry-candidate.jar -C classes optimus/Pulse.class
python3 verify-telemetry-patch.py
