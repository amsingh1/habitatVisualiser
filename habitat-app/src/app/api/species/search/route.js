import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import connectDB from '@/lib/mongodb';
import Species from '@/models/Species';
import escapeRegex from '@/lib/escapeRegex';

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 50;

/**
 * Species list lookups for the upload form (signed-in users only).
 *   ?query=fagus syl  names containing the text; those starting with it first
 *   ?name=...         the exact name, ignoring case
 * `available` is false while no list is loaded; the form then accepts any text.
 */
export async function GET(request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const name = searchParams.get('name')?.trim().replace(/\s+/g, ' ') || '';
    const query = searchParams.get('query')?.trim().replace(/\s+/g, ' ') || '';

    await connectDB();
    const available = (await Species.estimatedDocumentCount()) > 0;

    let species = [];
    if (available && name) {
      species = await Species.find({ name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } })
        .select('name rank')
        .limit(1)
        .lean();
    } else if (available && query.length >= MIN_QUERY_LENGTH) {
      const text = escapeRegex(query);
      species = await Species.aggregate([
        { $match: { name: { $regex: text, $options: 'i' } } },
        {
          $addFields: {
            other: {
              $cond: [{ $regexMatch: { input: '$name', regex: `^${text}`, options: 'i' } }, 0, 1],
            },
          },
        },
        { $sort: { other: 1, name: 1 } },
        { $limit: MAX_RESULTS },
        { $project: { name: 1, rank: 1 } },
      ]);
    }

    return NextResponse.json({ available, species });
  } catch (error) {
    console.error('Species search error:', error);
    return NextResponse.json({ message: 'Error searching species' }, { status: 500 });
  }
}
