// src/app/api/habitats/autocomplete/route.js
import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Habitat from '@/models/Habitat';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import escapeRegex from '@/lib/escapeRegex';
import { vegTypeSuggestionCondition, buildVegTypeSuggestions } from '@/lib/vegTypeSearch';
import wordStartRegex from '@/lib/wordStartRegex';

// API endpoint to get autocomplete suggestions
export async function GET(req) {
  try {
    await connectDB();
    
    // Get current user session
    const session = await getServerSession(authOptions);
    
    if (!session) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    
    // Get search parameters from URL
    const { searchParams } = new URL(req.url);
    const rawSearchText = searchParams.get('q') || '';
    const searchText = rawSearchText.trim();
    
    // Return empty results if search text is empty or only contains whitespace
    if (!searchText || searchText.length < 2) {
      return NextResponse.json({ suggestions: [] });
    }

    const searchField = searchParams.get('field') || 'habitatName'; // Default to habitatName
    const context = searchParams.get('context') || 'habitats';
    const limit = parseInt(searchParams.get('limit') || '20');
    
    // Identify the user
    const userId = session.user.id;
    const userEmail = session.user.email;
    
    // Build the search query
    let searchQuery = {};
    
    // If context is 'personal', only search user's own habitats
    if (context === 'personal') {
      if (userId) {
        searchQuery.user = userId;
      } else {
        searchQuery.userEmail = userEmail;
      }
    }

    // Vegetation type: match the record's own unit (alliance), its order or
    // its class, or the unit code. Each suggestion says which level it is.
    if (searchField === 'habitatName') {
      const orCondition = vegTypeSuggestionCondition(searchText);

      if (Object.keys(searchQuery).length > 0) {
        searchQuery = { $and: [searchQuery, orCondition] };
      } else {
        searchQuery = orCondition;
      }

      // One row per distinct unit, so many records of one type cannot crowd
      // out the other matches.
      const units = await Habitat.aggregate([
        { $match: searchQuery },
        {
          $group: {
            _id: {
              habitatName: '$habitatName',
              code: '$code',
              vegAlliance: '$vegAlliance',
              vegOrder: '$vegOrder',
              vegClass: '$vegClass',
            },
          },
        },
        { $replaceRoot: { newRoot: '$_id' } },
        { $sort: { habitatName: 1, code: -1 } },
      ]);

      return NextResponse.json({ suggestions: buildVegTypeSuggestions(units, searchText, limit) });
    }

    // Regular search for other fields
    if (searchText.trim()) {
      const fieldCondition = {
        // State/Region: match the start of any word (region or site name)
        [searchField]: searchField === 'state'
          ? wordStartRegex(searchText)
          : { $regex: '^' + escapeRegex(searchText), $options: 'i' }
      };

      if (Object.keys(searchQuery).length > 0) {
        searchQuery = { $and: [searchQuery, fieldCondition] };
      } else {
        searchQuery = fieldCondition;
      }
    }

    // Get distinct values for the search field
    const distinctValues = await Habitat.distinct(searchField, searchQuery);

    // Manually limit the results since .limit() can't be used with .distinct()
    const limitedValues = distinctValues.slice(0, limit);

    return NextResponse.json({ suggestions: limitedValues });
  } catch (error) {
    console.error('Error getting autocomplete suggestions:', error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}
