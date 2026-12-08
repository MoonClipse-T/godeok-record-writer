@echo off
chcp 65001 >nul
title 생활기록부 작성실
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
