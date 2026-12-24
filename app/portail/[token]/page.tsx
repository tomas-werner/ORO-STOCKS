import Portal from '../../../components/Portal'

export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <Portal token={token} />
}
