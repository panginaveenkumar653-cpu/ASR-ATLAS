// Steps that the tests of the whole app share.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { Linking } from 'react-native'
import App from '../App'
import { phone } from './phone'
import { makeServer } from './server'

export function newPhone() {
  phone.reset()
  const server = makeServer()
  global.fetch = server.fetch as unknown as typeof fetch
  jest.spyOn(Linking, 'getInitialURL').mockImplementation(async () => phone.link)
  return server
}
export const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 60)) })
export const stop = async () => { await cleanup(); await settle(); phone.stopApp() }
export const open = async () => { await render(<App />); await settle() }
/** Closes the app and opens it again. Files and secure storage stay. */
export const restart = async () => { await stop(); await open() }
export const press = async (name: string) => { await fireEvent.press(await screen.findByRole('button', { name })); await settle() }
export const has = (text: string | RegExp) => screen.queryAllByText(text).length > 0
export async function signIn(username = 'ravi', password = 'right') {
  await fireEvent.changeText(await screen.findByLabelText('Username'), username)
  await fireEvent.changeText(screen.getByLabelText('Password'), password)
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
  await settle()
}
