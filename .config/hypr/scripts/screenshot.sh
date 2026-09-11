#!/bin/bash
path="/tmp/grim/$(date +'%Y%m%d-%H%M%S').png"
grim -g "$(slurp)" "$path"
gradia $path
