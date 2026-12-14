#!/bin/bash

# true if the command is installed
function cmd_exists {
    command -v "$1" &>/dev/null
}
