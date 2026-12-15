#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mvn -B dependency:build-classpath -Dmdep.outputFile=classpath.txt
mkdir -p classes
javac --release 25 -cp "Optimus.jar:$(cat classpath.txt)" -d classes src/optimus/*.java
cp Optimus.jar Optimus-2.1.0-candidate.jar
jar uf Optimus-2.1.0-candidate.jar -C classes .
jar tf Optimus-2.1.0-candidate.jar | grep -E 'optimus/(Pulse|PerformanceManager|MinecraftAnnouncement).class'
