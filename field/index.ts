import { registerRootComponent } from 'expo'
import App from './src/App'
import { watchOurServer } from './src/ui/network'

watchOurServer()
registerRootComponent(App)
