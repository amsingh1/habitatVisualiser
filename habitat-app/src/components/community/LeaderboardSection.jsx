'use client';

import React from 'react';

export default function LeaderboardSection({
  title,
  description,
  users,
  showTimestamp,
  layoutType = 'list',
  scoreKey = 'uploadCount',
  scoreLabelSingular = 'record',
  scoreLabelPlural = 'records',
  showVegTypeCount = true,
}) {
  const titleRow = (
    <div className="relative flex w-fit max-w-full items-center gap-2 mb-4">
      <h3 className="text-xl font-semibold">{title}</h3>
      {description && (
        <div className="group flex items-center">
          <span className="text-gray-400 cursor-help text-sm select-none">ⓘ</span>
          {/* Positioned against the title row, not the icon: centred on the icon it
              reached past the screen edge and widened the page on phones */}
          <div className="absolute right-0 bottom-full mb-2 w-64 max-w-full bg-gray-800 text-white text-xs rounded-md px-3 py-2 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-150 z-10 shadow-lg">
            {description}
          </div>
        </div>
      )}
    </div>
  );

  if (!users || users.length === 0) {
    return (
      <div className="mb-12">
        {titleRow}
        <p className="text-gray-500">No data available</p>
      </div>
    );
  }

  // Grid layout for Recently Active
  if (layoutType === 'grid') {
    return (
      <div className="mb-8">
        {titleRow}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {users.slice(0, 10).map((user) => (
            <UserCard
              key={user.userId}
              user={user}
              showTimestamp={showTimestamp}
              scoreKey={scoreKey}
              scoreLabelSingular={scoreLabelSingular}
              scoreLabelPlural={scoreLabelPlural}
              showVegTypeCount={showVegTypeCount}
            />
          ))}
        </div>
      </div>
    );
  }

  // List layout for leaderboards
  return (
    <div className="mb-8">
      {titleRow}
      <ol className="space-y-3">
        {users.slice(0, 5).map((user, index) => (
          <UserRow
            key={user.userId}
            rank={index + 1}
            user={user}
            showTimestamp={showTimestamp}
            scoreKey={scoreKey}
            scoreLabelSingular={scoreLabelSingular}
            scoreLabelPlural={scoreLabelPlural}
            showVegTypeCount={showVegTypeCount}
          />
        ))}
      </ol>
    </div>
  );
}

// Helper functions
const getInitials = (name) => {
  if (!name) return '?';
  const parts = name.split(' ');
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.substring(0, 2).toUpperCase();
};

const formatTimestamp = (date) => {
  try {
    const now = new Date();
    const uploadDate = new Date(date);
    const diffInMs = now - uploadDate;
    const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
    const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
    const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

    if (diffInMinutes < 1) return 'just now';
    if (diffInMinutes < 60) return `about ${diffInMinutes} minute${diffInMinutes > 1 ? 's' : ''} ago`;
    if (diffInHours < 24) return `about ${diffInHours} hour${diffInHours > 1 ? 's' : ''} ago`;
    if (diffInDays < 30) return `about ${diffInDays} day${diffInDays > 1 ? 's' : ''} ago`;
    
    const diffInMonths = Math.floor(diffInDays / 30);
    return `about ${diffInMonths} month${diffInMonths > 1 ? 's' : ''} ago`;
  } catch (err) {
    return 'recently';
  }
};

// Card component for Recently Active (grid layout)
function UserCard({ user, showTimestamp, scoreKey, scoreLabelSingular, scoreLabelPlural, showVegTypeCount }) {
  const score = user[scoreKey] ?? 0;
  const handleCardClick = () => {
    window.location.href = `/habitats?user=${user.userId}`;
  };

  return (
    <div
      className="bg-white rounded-lg shadow-md overflow-hidden hover:shadow-lg transition-shadow duration-300 cursor-pointer"
      onClick={handleCardClick}
    >
      {/* User Profile Picture */}
      <div className="relative h-32 bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
        {user.userImage ? (
          <img
            src={user.userImage}
            alt={user.userName}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center text-xl font-bold text-gray-700">
            {getInitials(user.userName)}
          </div>
        )}
      </div>

      {/* User Info */}
      <div className="p-3">
        <h4 className="font-semibold text-sm mb-1 truncate text-emerald-700">
          {user.userName}
        </h4>
        {user.habitatName && (
          <p className="text-xs text-gray-600 truncate">added {user.habitatName}</p>
        )}
        <p className="text-xs text-gray-500 mt-1">
          <span className="text-green-600 font-semibold">{score}</span>
          {' '}{score === 1 ? scoreLabelSingular : scoreLabelPlural}
          {showVegTypeCount && user.vegetationTypeCount != null && (
            <> · <span className="text-emerald-700 font-semibold">{user.vegetationTypeCount}</span> {user.vegetationTypeCount === 1 ? 'veg. type' : 'veg. types'}</>
          )}
        </p>
        {showTimestamp && user.lastUpload && (
          <p className="text-xs text-gray-500 mt-1">
            {formatTimestamp(user.lastUpload)}
          </p>
        )}
      </div>
    </div>
  );
}

// Row component for leaderboards (list layout)
function UserRow({ rank, user, showTimestamp, scoreKey, scoreLabelSingular, scoreLabelPlural, showVegTypeCount }) {
  const score = user[scoreKey] ?? 0;
  return (
    <li className="flex items-center space-x-3 py-2">
      {/* Rank */}
      <span className="text-lg font-semibold text-gray-700 w-6">{rank}.</span>

      {/* User Avatar */}
      <div className="flex-shrink-0">
        {user.userImage ? (
          <img
            src={user.userImage}
            alt={user.userName}
            className="w-12 h-12 rounded-full object-cover"
          />
        ) : (
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white font-bold">
            {getInitials(user.userName)}
          </div>
        )}
      </div>

      {/* User Info */}
      <div className="flex-grow">
        <div className="flex items-center space-x-2">
          <span className="text-gray-900 font-medium">{user.userName}</span>
        </div>
        <div className="text-sm text-gray-600">
          <span className={`${score > 999 ? 'text-orange-600 font-bold' : 'text-green-600 font-semibold'}`}>
            {score.toLocaleString()}
          </span>
          <span className="text-gray-500"> {score === 1 ? scoreLabelSingular : scoreLabelPlural}</span>
          {showVegTypeCount && user.vegetationTypeCount != null && (
            <span className="text-gray-400">
              {' · '}
              <span className="text-emerald-700 font-semibold">{user.vegetationTypeCount.toLocaleString()}</span>
              {' '}{user.vegetationTypeCount === 1 ? 'veg. type' : 'veg. types'}
            </span>
          )}
          {showTimestamp && user.lastUpload && (
            <span className="text-gray-400"> • uploaded {formatTimestamp(user.lastUpload)}</span>
          )}
        </div>
      </div>
    </li>
  );
}

