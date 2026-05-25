#!/bin/bash

function cmd_exists {
    cmd=$1
    echo inside function
    if command -v $cmd&>/dev/null; then
        return 0
    else
        return 1
    fi
}

