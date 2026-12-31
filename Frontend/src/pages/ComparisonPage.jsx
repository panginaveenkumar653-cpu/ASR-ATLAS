import { useParams } from 'react-router'
import Comparison from '../compare/Comparison.jsx'

export default function ComparisonPage() {
  const { id } = useParams()
  return (
    <>
      <h1>Photo comparison</h1>
      <Comparison key={id} id={id} />
    </>
  )
}
