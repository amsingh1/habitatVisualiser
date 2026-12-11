import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Habitat from '@/models/Habitat';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import escapeRegex from '@/lib/escapeRegex';
import { vegTypeCondition } from '@/lib/vegTypeSearch';
import wordStartRegex from '@/lib/wordStartRegex';

export async function GET(req) {
  try {
    await connectDB();
    
    // Get current user session
    const session = await getServerSession(authOptions);
    
    if (!session) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    
    // Get URL for query parameters
    const { searchParams } = new URL(req.url);
    
    // Get filter and sort parameters
    const monthFilter = searchParams.get('monthFilter');
    const yearFilter = searchParams.get('yearFilter');
    const sortBy = searchParams.get('sortBy') || 'upload_desc';
    
    // Get individual advanced search parameters
    const advancedHabitatName = searchParams.get('habitatName');
    const advancedCountry = searchParams.get('country');
    const advancedState = searchParams.get('state');
    const advancedGroup = searchParams.get('group');
    
    const hasAdvancedSearch = advancedHabitatName || advancedCountry || advancedState || advancedGroup;
    
    // Identify the user (first try with id, then email if id is not available)
    const userId = session.user.id;
    const userEmail = session.user.email;
    
    // Build query for user's habitats
    let query = {};
    let andConditions = [];
    
    // Always filter by user
    if (userId) {
      andConditions.push({ user: userId });
    } else {
      andConditions.push({ userEmail: userEmail });
    }
    
    // Check if advanced search criteria is provided
    if (hasAdvancedSearch) {
      // Add conditions for each non-empty field
      if (advancedHabitatName && advancedHabitatName.trim()) {
        // Vegetation type matches the alliance, order or class
        andConditions.push(vegTypeCondition(advancedHabitatName.trim()));
      }

      if (advancedCountry && advancedCountry.trim()) {
        andConditions.push({
          country: { $regex: '^' + escapeRegex(advancedCountry.trim()), $options: 'i' }
        });
      }

      if (advancedState && advancedState.trim()) {
        andConditions.push({
          // State/Region: match the start of any word (region or site name)
          state: wordStartRegex(advancedState.trim())
        });
      }

      if (advancedGroup && advancedGroup.trim()) {
        // For group, search by habitatName
        andConditions.push({
          habitatName: { $regex: '^' + escapeRegex(advancedGroup.trim()), $options: 'i' }
        });
      }
    }
    
    // Combine AND conditions
    if (andConditions.length > 0) {
      query.$and = andConditions;
    }
    
    // Month filter (based on observation date)
    if (monthFilter && monthFilter !== 'all') {
      const month = parseInt(monthFilter);
      if (!query.$and) {
        query.$and = [];
      }
      query.$and.push({
        $expr: { $eq: [{ $month: '$date' }, month] }
      });
    }
    
    // Year filter (based on observation date)
    if (yearFilter && yearFilter !== 'all') {
      const year = parseInt(yearFilter);
      if (!query.$and) {
        query.$and = [];
      }
      query.$and.push({
        $expr: { $eq: [{ $year: '$date' }, year] }
      });
    }
    
    // Determine sort option
    let sortOption = { createdAt: -1 }; // default
    switch(sortBy) {
      case 'upload_asc':
        sortOption = { createdAt: 1 };
        break;
      case 'observation_desc':
        sortOption = { date: -1 };
        break;
      case 'observation_asc':
        sortOption = { date: 1 };
        break;
      case 'vegetation_asc':
        sortOption = { habitatName: 1 };
        break;
      case 'vegetation_desc':
        sortOption = { habitatName: -1 };
        break;
      default:
        sortOption = { createdAt: -1 };
    }
    
    // Fetch habitat entries for the current user with filters and sorting
    const habitats = await Habitat.find(query).sort(sortOption);
    
    return NextResponse.json({ habitats });
  } catch (error) {
    console.error('Error fetching user habitats:', error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}