@echo off
setlocal ENABLEDELAYEDEXPANSION

REM Generate a JWT using orchestrator-service's dependencies (jsonwebtoken)
REM Usage:
REM   get-token.bat [subject] [expires] [secret] [issuer] [audience]
REM Defaults:
REM   subject = demo-user
REM   expires = 1h
REM   secret  = from service env (JWT_SECRET) or dev_secret_change_me
REM   issuer  = from service env (JWT_ISSUER) or mini-project-issuer
REM   audience= from service env (JWT_AUDIENCE) or mini-project-audience

set SUB=%~1
if "%SUB%"=="" set SUB=demo-user

set EXP=%~2
if "%EXP%"=="" set EXP=1h

set SECRET=%~3
set ISS=%~4
set AUD=%~5

echo Generating JWT...

docker compose run --rm -T ^
  -e SUB="%SUB%" -e EXP="%EXP%" ^
  -e SECRET="%SECRET%" -e ISS="%ISS%" -e AUD="%AUD%" ^
  orchestrator-service ^
  node -e "const jwt=require('jsonwebtoken'); const secret=process.env.SECRET||process.env.JWT_SECRET||'dev_secret_change_me'; const iss=process.env.ISS||process.env.JWT_ISSUER||'mini-project-issuer'; const aud=process.env.AUD||process.env.JWT_AUDIENCE||'mini-project-audience'; const sub=process.env.SUB||'demo-user'; const expiresIn=process.env.EXP||'1h'; console.log(jwt.sign({ sub }, secret, { issuer: iss, audience: aud, expiresIn }));"

endlocal
echo
echo =================================Hapi-Hapi=================================================
pause

