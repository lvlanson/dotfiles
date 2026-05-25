--[[
-- for every element with opening/closing syntax such
-- as ", (, [, {, ' it will automatically generate a 
-- closing counterpart
-- ]]

return {
    'windwp/nvim-autopairs',
    event = "InsertEnter",
    config = true
    -- use opts = {} for passing setup options
    -- this is equivalent to setup({}) function
}
