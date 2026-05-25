--[[

Restores the last session on close
 - auto_save on close
 - auto_restore last session
 - starting nvim blank, tries to restore session from cwd
 - starting nvim ., tries to restore session from that directory
 - starting nvim file.txt, Autosession wont do anything
 - :Autosession restore can in any case possibly restore a previous session

--]]

vim.o.sessionoptions="blank,buffers,curdir,folds,help,tabpages,winsize,winpos,terminal,localoptions"
return {
  "rmagatti/auto-session",
  lazy = false,

  ---enables autocomplete for opts
  ---@module "auto-session"
  ---@type AutoSession.Config
  opts = {
    suppressed_dirs = { "~/", "~/Projects", "~/Downloads", "/" },
    -- log_level = 'debug',
  },
}

