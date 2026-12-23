import { randomUUID, createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { ownerTx, initCompany } from './database'
import { today, label, roles, stages } from '../lib/shared'
import {
  projects,
  units,
  users,
  notaries,
  fields,
  deals,
  clients,
  acts,
  payments,
  encumbrances,
  businessSettings,
  reservationOptions,
  waitlistEntries,
  preparedNotifications,
  vefaProfiles,
  vefaProfileLines,
  projectCompliance,
  constructionMilestones,
  dealInstallments,
  bankRemittances,
  cheques,
  unitTitles,
  titleEvents,
  documentTemplates,
  generatedDocuments,
  portalAccess,
  portalRequests,
  privacyConsents,
} from '../db/schema'
import { scheduleAmounts } from '../lib/vefa'
import { asCents } from '../lib/shared'
import { defaultSettings } from '../lib/shared'
export const demoEmail = 'orostocks.demo.admin@gmail.com'
export function past(n: number) {
  return new Date(Date.parse(today()) - n * 86400000).toISOString().slice(0, 10)
}
async function fakePDF(dir: string, ref: string, stage: string, lot: string) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  page.drawText('ORO-STOCKS', { x: 50, y: 765, size: 24, font, color: rgb(0.063, 0.298, 0.196) })
  page.drawText('EXEMPLE FICTIF SANS VALEUR JURIDIQUE', { x: 50, y: 700, size: 14, font })
  page.drawText(label(stage) + '   /   ' + ref + '   /   Lot ' + lot, { x: 50, y: 630, size: 15 })
  const b = await doc.save(),
    id = randomUUID()
  await writeFile(join(dir, id + '.pdf'), b)
  return {
    cloudinary_asset_id: id,
    cloudinary_version: 1,
    sha256_hash: createHash('sha256').update(b).digest('hex'),
  }
}
export async function seed(dir: string) {
  if (new URL(process.env.DIRECT_URL!).pathname !== '/oro_stocks_demo')
    throw Error('Données de démonstration limitées à la base oro_stocks_demo')
  return ownerTx(async (tx) => {
    const admin = await initCompany(tx, 'Atlas Promotion', demoEmail, 'Yanis Benali')
    const t = admin.tenant_id,
      base = { tenant_id: t }
    for (const [i, r] of roles.slice(1).entries())
      await tx.insert(users).values({
        ...base,
        role: r,
        email: 'orostocks.demo.' + r.toLowerCase() + '@gmail.com',
        name: ['Amal Alaoui', 'Salma Berrada', 'Mounir Saadi', 'Leïla Hamdi'][i],
      })
    const ps = await tx
      .insert(projects)
      .values(
        [
          ['Résidence Alia', 'Casablanca'],
          ['Les Jardins de l’Atlas', 'Marrakech'],
          ['Rivage Marina', 'Tanger'],
          ['Parc Andalou', 'Rabat'],
        ].map(([name, city], i) => ({ ...base, name, city, tf_mere: 48200 + i + '/0' + (i + 1) })),
      )
      .returning()
    const ns = await tx
      .insert(notaries)
      .values(
        ['Me A. Bennani', 'Me S. Amrani', 'Me I. Cherkaoui', 'Me L. Tazi'].map((name, i) => ({
          ...base,
          name,
          city: ps[i].city,
          email: 'etude' + i + '@example.com',
        })),
      )
      .returning()
    await tx.insert(fields).values([
      { ...base, entity_type: 'units', field_type: 'TEXT', field_key: 'cf_bloc', label: 'Bâtiment' },
      { ...base, entity_type: 'units', field_type: 'NUMBER', field_key: 'cf_floor', label: 'Étage' },
      {
        ...base,
        entity_type: 'deals',
        field_type: 'SELECT',
        field_key: 'cf_source',
        label: 'Canal de vente',
        options: ['Agence', 'Direct'],
      },
    ])
    const names = [
      'Samira Idrissi',
      'Amine El Fassi',
      'Karim Mansouri',
      'Hiba Bennani',
      'Imane Bennis',
      'Rachid Alaoui',
      'Salma Chafik',
      'Mehdi Tahiri',
      'Nora Saïdi',
      'Ali Rahmani',
      'Yasmine Berrada',
      'Omar Saad',
      'Sofia Naciri',
      'Nada Rais',
      'Othmane Alami',
      'Lina Bensaïd',
      'Soufiane Jalal',
      'Houda Fikri',
      'Ismail Sabri',
      'Ahmed Lahlou',
      'Sanae Rami',
      'Youssef Chraïbi',
      'Nabil Alaoui',
      'Meriem Khalid',
      'Badr Amine',
      'Leïla Ziani',
      'Rania Aziz',
      'Karim Hamdi',
      'Nour Lamrani',
      'Amina Serraj',
      'Kenza Amrani',
      'Nadia Naciri',
      'Jalal Fadili',
      'Jihane Naji',
      'Anas Saïdi',
      'Rita El Amrani',
    ]
    const us = await tx
      .insert(units)
      .values(
        Array.from({ length: 96 }, (_, i) => {
          const project = ps[i % 4],
            block = 'ABCD'[i % 4],
            n = Math.floor(i / 4),
            parking = n >= 21,
            shop = n === 20
          return {
            ...base,
            project_id: project.id,
            lot_code: block + '-' + (parking ? 'P' : '') + String(101 + n).padStart(3, '0'),
            kind: parking ? 'Parking' : shop ? 'Commerce' : 'Appartement',
            tf_individuel: 10380 + i + '/' + ((i % 4) + 1),
            area: String(parking ? 14 : shop ? 120 : 67 + ((i * 7) % 54)),
            base_price: String(parking ? 90000 : shop ? 1400000 : 720000 + ((i * 29) % 42) * 10000),
            custom_data: { cf_bloc: block, cf_floor: parking ? -1 : shop ? 0 : Math.floor(n / 5) + 1 },
          }
        }),
      )
      .returning()
    const mortgageIds = [1, 4, 8, 14, 19, 23, 26, 38, 53, 60]
    for (const i of mortgageIds)
      await tx.insert(encumbrances).values({
        ...base,
        unit_id: us[i].id,
        bank: ['Banque Atlas', 'Banque du Parc'][i % 2],
        reference: 'HYP-' + (810 + i),
        requested_at: i % 3 === 0 ? null : past(i + 5),
      })
    for (let i = names.length - 1; i >= 0; i--) {
      const u = us[i],
        price = Number(u.base_price) - 20000
      const [client] = await tx
        .insert(clients)
        .values({ ...base, name: names[i] })
        .returning()
      const [d] = await tx
        .insert(deals)
        .values({
          ...base,
          client_id: client.id,
          unit_id: u.id,
          notary_id: ns[(i + Math.floor(i / 4)) % 4].id,
          agreed_price: String(price),
          compromis_deadline: past(-20),
          custom_data: { cf_source: i % 2 ? 'Direct' : 'Agence' },
        })
        .returning()
      const end = i === 35 ? -1 : i >= 29 ? 2 : (i * 5 + 1) % 3
      const age = [46, 42, 38, 33, 31][i] || ((i * 5) % 24) + 4
      for (let j = 0; j <= end; j++) {
        const done = j < end || i >= 22
        const at = age + 18 * (end - j),
          ref = 'ACT-' + (1800 + i * 3 + j),
          signed = done || i % 3 === 0
        const doc = done ? await fakePDF(dir, ref, stages[j], u.lot_code) : undefined
        await tx.insert(acts).values({
          ...base,
          deal_id: d.id,
          act_type: stages[j],
          sent_at: past(at + 3),
          reminded_at: i % 2 === 0 && !done ? past(at) : null,
          signed_at: signed ? past(at + 2) : null,
          received_at: done ? past(at) : null,
          ref_number: signed ? ref : null,
          ...(j === 2 && done
            ? {
                dgi_receipt_number: 'DG-' + i,
                ancfcc_requisition_no: 'RF-' + i,
                registered_at: past(at + 1),
              }
            : {}),
          ...(doc
            ? {
                ...doc,
                cloudinary_public_id: [
                  'immo',
                  t,
                  u.project_id,
                  d.id,
                  doc.cloudinary_asset_id + '.pdf',
                ].join('/'),
                validated_by: admin.id,
                validated_at: past(at) + 'T15:00:00Z',
              }
            : {}),
        })
      }
      if (end >= 0) {
        const escrow = i % 5 === 0 && i < 28
        await tx.insert(payments).values({
          ...base,
          deal_id: d.id,
          paid_at: past(age),
          method: i % 2 ? 'Chèque' : 'Virement',
          amount: String(i >= 29 ? price : 100000 + (i % 6) * 50000),
          reference: 'ENC-' + (3421 + i),
          vat_rate: i % 2 ? '20' : '0',
          is_escrow: escrow,
          is_released: !escrow,
          released_at: escrow ? null : past(age),
        })
      }
    }
    // Lot 2 : règles de vente, une option en cours, sa liste d'attente et une
    // relance notaire préparée (journal seul, aucun envoi).
    await tx.insert(businessSettings).values({ ...base, ...defaultSettings, updated_by: admin.id })
    const optionUnit = us[40]
    const [optionClient] = await tx
      .insert(clients)
      .values({ ...base, name: 'Client Option (fictif)' })
      .returning()
    await tx.insert(reservationOptions).values({
      ...base,
      unit_id: optionUnit.id,
      client_id: optionClient.id,
      agreed_price: optionUnit.base_price,
      deposit_amount: '50000',
      expires_at: new Date(Date.now() + 5 * 86400000).toISOString(),
      created_by: admin.id,
    })
    for (const name of ['Candidate Attente 1 (fictif)', 'Candidat Attente 2 (fictif)']) {
      const [waitingClient] = await tx
        .insert(clients)
        .values({ ...base, name })
        .returning()
      await tx.insert(waitlistEntries).values({
        ...base,
        unit_id: optionUnit.id,
        client_id: waitingClient.id,
        agreed_price: optionUnit.base_price,
        created_by: admin.id,
      })
    }
    const [lateAct] = await tx
      .select()
      .from(acts)
      .where(
        sql`${acts.tenant_id} = ${t} and ${acts.received_at} is null and ${acts.validated_at} is null`,
      )
      .limit(1)
    if (lateAct) {
      const [deal] = await tx
        .select()
        .from(deals)
        .where(sql`${deals.id} = ${lateAct.deal_id}`)
      await tx.insert(preparedNotifications).values({
        ...base,
        recipient_name: ns[0].name,
        recipient_email: ns[0].email,
        subject: 'Relance — exemple fictif préparé',
        body: 'Bonjour,\n\nExemple fictif de relance notaire préparée et journalisée. Aucun envoi externe n’a été effectué.',
        notary_id: deal.notary_id,
        deal_id: deal.id,
        act_id: lateAct.id,
        dedupe_key: 'seed:' + lateAct.id,
        prepared_by: admin.id,
      })
    }

    // Lot 3 VEFA (fictif) : profil société d'exemple, conformité et jalons du
    // premier programme, échéanciers générés pour ses dossiers en cours.
    // Pourcentages d'illustration uniquement, sans valeur légale.
    const [vefaProfile] = await tx
      .insert(vefaProfiles)
      .values({
        ...base,
        name: 'Échéancier exemple (fictif)',
        status: 'DRAFT',
        notes:
          'Exemple de démonstration : remplacez par vos pourcentages contractuels validés par votre notaire.',
        created_by: admin.id,
      })
      .returning()
    const vefaLines = [
      ['Signature du compromis', 'signature', '10', 'SIGNING'],
      ['Fondations achevées', 'fondations', '20', 'MILESTONE'],
      ['Gros œuvre achevé', 'gros_oeuvre', '30', 'MILESTONE'],
      ['Second œuvre achevé', 'second_oeuvre', '25', 'MILESTONE'],
      ['Livraison', 'livraison', '15', 'DELIVERY'],
    ] as const
    for (const [i, [label, key, percent, trigger]] of vefaLines.entries())
      await tx.insert(vefaProfileLines).values({
        ...base,
        profile_id: vefaProfile.id,
        sort_order: i + 1,
        milestone_key: key,
        label,
        percent,
        trigger_type: trigger,
      })
    await tx
      .update(vefaProfiles)
      .set({ status: 'ACTIVE' })
      .where(sql`${vefaProfiles.id} = ${vefaProfile.id}`)
    await tx.insert(projectCompliance).values({
      ...base,
      project_id: ps[0].id,
      permit_number: 'PC-2026-0000 (fictif)',
      permit_issued_at: past(300),
      permit_expires_at: past(-400),
      guarantee_kind: 'Garantie d’achèvement (fictive)',
      guarantee_issuer: 'Banque Atlas (fictive)',
      guarantee_reference: 'GA-2026-0000 (fictive)',
      guarantee_amount: '5000000',
      guarantee_issued_at: past(280),
      guarantee_expires_at: past(-20),
      updated_by: admin.id,
    })
    for (const [i, [label, key]] of vefaLines.slice(1, 4).entries())
      await tx.insert(constructionMilestones).values({
        ...base,
        project_id: ps[0].id,
        milestone_key: key,
        label,
        sort_order: i + 1,
        planned_at: past(-60 * (i + 1)),
        created_by: admin.id,
      })
    const demoDeals = await tx
      .select({ deal: deals, unit: units })
      .from(deals)
      .innerJoin(units, sql`${units.id} = ${deals.unit_id}`)
      .where(
        sql`${deals.tenant_id} = ${t} and ${units.project_id} = ${ps[0].id} and ${deals.status} in ('DRAFT','ACTIVE')`,
      )
      .limit(6)
    for (const { deal } of demoDeals) {
      const amounts = scheduleAmounts(
        asCents(deal.agreed_price),
        vefaLines.map(([, , percent]) => ({ percent })),
      )
      for (const [i, [label, key, percent, trigger]] of vefaLines.entries())
        await tx.insert(dealInstallments).values({
          ...base,
          deal_id: deal.id,
          profile_id: vefaProfile.id,
          sort_order: i + 1,
          milestone_key: key,
          label,
          trigger_type: trigger,
          percent,
          amount: (amounts[i] / 100).toFixed(2),
          created_by: admin.id,
        })
    }
    // Lot 4 encaissements (fictif) : un chèque en portefeuille à échéance
    // proche et un chèque remis en banque, sur les premiers dossiers démo.
    if (demoDeals.length >= 2) {
      await tx.insert(cheques).values({
        ...base,
        deal_id: demoDeals[0].deal.id,
        cheque_number: '0001234 (fictif)',
        bank: 'Banque Atlas (fictive)',
        amount: '50000',
        vat_rate: '20',
        received_at: past(10),
        due_at: past(-5),
        note: 'Exemple fictif de chèque en portefeuille.',
        created_by: admin.id,
      })
      const [remittance] = await tx
        .insert(bankRemittances)
        .values({
          ...base,
          reference: 'RB-' + today().slice(0, 4) + '-0001',
          bank: 'Banque Atlas (fictive)',
          deposited_at: past(2),
          total_amount: '40000',
          cheque_count: 1,
          note: 'Bordereau fictif de démonstration.',
          created_by: admin.id,
        })
        .returning()
      const [remitted] = await tx
        .insert(cheques)
        .values({
          ...base,
          deal_id: demoDeals[1].deal.id,
          cheque_number: '0005678 (fictif)',
          bank: 'Banque du Parc (fictive)',
          amount: '40000',
          vat_rate: '20',
          received_at: past(20),
          due_at: past(3),
          created_by: admin.id,
        })
        .returning()
      await tx
        .update(cheques)
        .set({ status: 'REMITTED', remittance_id: remittance.id, remitted_at: past(2) })
        .where(sql`${cheques.id} = ${remitted.id}`)
    }

    // Lot 5 (fictif) : quote-parts du premier programme, événement foncier,
    // modèle et document FR/AR, accès portail, demande SAV et consentement.
    // Aucune CIN fictive chiffrée : la clé reste hors démonstration.
    const firstProjectUnits = us.filter((u) => u.project_id === ps[0].id)
    for (const [i, unit] of firstProjectUnits.entries())
      await tx
        .update(unitTitles)
        .set({
          quote_part_numerator: 100 + i,
          quote_part_denominator: 10000,
          conservation: 'Conservation fictive',
          updated_by: admin.id,
        })
        .where(sql`${unitTitles.unit_id} = ${unit.id}`)
    if (firstProjectUnits[0])
      await tx.insert(titleEvents).values({
        ...base,
        unit_id: firstProjectUnits[0].id,
        kind: 'NOTE',
        event_at: past(15),
        reference: 'Exemple fictif',
        note: 'Suivi TF de démonstration : éclatement et quote-part fictifs.',
        created_by: admin.id,
      })
    await tx.insert(documentTemplates).values({
      ...base,
      name: 'Relevé de solde Atlas (fictif)',
      kind: 'BALANCE_STATEMENT',
      language: 'BILINGUAL',
      title: 'Relevé de solde {reference} — lot {lot} / كشف الرصيد {reference} — القطعة {lot}',
      body:
        '{societe}\n\nRelevé de solde au {date} — {acquereur}, lot {lot}, {projet}.\nPrix : {prix} MAD · payé : {paye} MAD · solde : {solde} MAD.\n\n———\n\nكشف الرصيد بتاريخ {date} — {acquereur}، القطعة {lot}، {projet}.\nالثمن: {prix} درهم · المؤدى: {paye} درهم · الرصيد: {solde} درهم.',
      created_by: admin.id,
      updated_by: admin.id,
    })
    if (demoDeals.length) {
      const demoDeal = demoDeals[0].deal
      const body =
        'Atlas Promotion\n\nRelevé de solde fictif de démonstration, sans valeur contractuelle.'
      await tx.insert(generatedDocuments).values({
        ...base,
        deal_id: demoDeal.id,
        kind: 'BALANCE_STATEMENT',
        language: 'BILINGUAL',
        reference: 'DOC-' + today().slice(0, 4) + '-0001',
        title: 'Relevé de solde fictif / كشف رصيد تجريبي',
        body,
        sha256_hash: createHash('sha256').update(body).digest('hex'),
        shared_with_buyer: true,
        issued_by: admin.id,
      })
      const [access] = await tx
        .insert(portalAccess)
        .values({
          ...base,
          deal_id: demoDeal.id,
          client_id: demoDeal.client_id,
          token_hash: createHash('sha256').update(randomUUID()).digest('hex'),
          expires_at: new Date(Date.now() + 90 * 86400000).toISOString(),
          consent_at: new Date().toISOString(),
          created_by: admin.id,
        })
        .returning()
      await tx.insert(privacyConsents).values({
        ...base,
        client_id: demoDeal.client_id,
        purpose: 'PORTAL',
        status: 'GRANTED',
        source: 'PORTAL',
        notice_version: defaultSettings.privacy_notice_version,
        note: 'Consentement fictif de démonstration.',
      })
      await tx.insert(portalRequests).values({
        ...base,
        deal_id: demoDeal.id,
        client_id: demoDeal.client_id,
        portal_access_id: access.id,
        kind: 'SAV',
        subject: 'Question fictive sur la livraison',
        body: 'Exemple fictif de demande SAV depuis le portail acquéreur.',
      })
    }
    return admin
  })
}
