import { NextResponse } from 'next/server'
import { publicShowcase } from '@/lib/server/commercial'
import { fail } from '@/lib/server/http'

export const dynamic = 'force-dynamic'

// Vitrine publique P3 : lecture seule par slug opt-in société, projection
// liste blanche (aucun TF, client ou UUID, prix seulement si opt-in lot).
// Slug inconnu ou vitrine fermée : même 404, sans révéler de société.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params
    const value = await publicShowcase(slug)
    return NextResponse.json(value, {
      headers: { 'Cache-Control': 'public, max-age=60', 'X-Robots-Tag': 'noindex' },
    })
  } catch (e) {
    const response = fail(e)
    // 404 uniforme : même corps pour slug invalide, inconnu ou fermé.
    if (response.status === 404)
      return NextResponse.json(
        { error: 'Vitrine introuvable' },
        { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } },
      )
    return response
  }
}
