# Nuxt selects v3 when the workspace declares nitro. Use the frozen install
# and prevent pnpm from reinstalling after this temporary manifest change.
ln -s ../.github/nitro-v3/node_modules/nitro node_modules/nitro
nitro_version=$(node -p "require('nitro/package.json').version")
npm pkg set "devDependencies.nitro=$nitro_version"
export pnpm_config_verify_deps_before_run=false
