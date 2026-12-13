export const minimumPaperFetchVersion = '8.5.0'
export const paperFetchRequirement = `需要 paper-fetch ${minimumPaperFetchVersion} 或更高正式版`

export const dependencyRepair = {
  node: 'nvm install 24 && nvm use 24',
  paperFetch: 'https://github.com/Dictation354/paper-fetch-skill/releases/latest'
} as const
